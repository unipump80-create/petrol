"""Тесты загрузчиков с мокированным HTTP: russiabase, cardoil, gdebenz, community chat."""
import json
from unittest.mock import patch, MagicMock

import httpx
import pytest

from app.models import Station, Price, StationAvail, FuelReport
from app.services import russiabase_loader, cardoil_loader
from app.services.brands import normalize_brand


# ===== russiabase =====

def _rb_page(records, pages=1, coords=None):
    """Фабрика __NEXT_DATA__ ответа russiabase."""
    coords = coords or {}
    listing_map = [{"poiid": r["poiid"], "X": str(c[1]), "Y": str(c[0])}
                   for r, c in zip(records, coords.values())] if coords else []
    data = {
        "props": {"pageProps": {
            "listing": {"listing": records, "pages": pages},
            "listingMap": {"listing": listing_map},
        }}
    }
    return f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script>'


class TestRussiabaseFetch:
    def test_fetch_filters_by_bbox(self, monkeypatch):
        """Только станции внутри bbox Иваново проходят."""
        inside = {"poiid": "1", "name": "OK"}
        outside = {"poiid": "2", "name": "Далёкая"}
        records = [inside, outside]
        coords = {
            "1": (57.0, 40.97),   # внутри bbox
            "2": (55.0, 37.0),    # Москва — вне bbox
        }
        listing_map = [
            {"poiid": "1", "X": "40.97", "Y": "57.0"},
            {"poiid": "2", "X": "37.0", "Y": "55.0"},
        ]
        page_data = {
            "props": {"pageProps": {
                "listing": {"listing": records, "pages": 1},
                "listingMap": {"listing": listing_map},
            }}
        }
        html = f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(page_data)}</script>'

        mock_resp = MagicMock()
        mock_resp.text = html
        mock_resp.raise_for_status = MagicMock()

        mock_client = MagicMock()
        mock_client.get.return_value = mock_resp
        mock_client.__enter__ = MagicMock(return_value=mock_client)
        mock_client.__exit__ = MagicMock(return_value=False)

        monkeypatch.setattr(httpx, "Client", lambda **kw: mock_client)

        result, _ = russiabase_loader.fetch_ivanovo()
        poiids = {r["poiid"] for r in result}
        assert "1" in poiids
        assert "2" not in poiids

    def test_load_zero_stations_logs_error(self, db_session, monkeypatch, caplog):
        """0 станций = алерт на поломку парсинга."""
        monkeypatch.setattr(russiabase_loader, "fetch_ivanovo", lambda: ([], {}))
        import logging
        with caplog.at_level(logging.ERROR):
            ns, npr = russiabase_loader.load_ivanovo(db_session)
        assert ns == 0
        assert "ПУСТОЙ парсинг" in caplog.text


# ===== cardoil =====

class TestCardoil:
    def _mock_cardoil_json(self, stations_data):
        """Генерирует FilterAZS.json ответ."""
        headers = ["ID", "Brand", "latitude", "longitude",
                    "DT", "Ai92", "Ai95", "Ai98", "Ai100", "Gaz", "Metan",
                    "DTP", "Ai92P", "Ai95P"]
        data = []
        for s in stations_data:
            row = [None] * len(headers)
            row[0] = s["id"]
            row[1] = s["brand"]
            row[2] = s["lat"]
            row[3] = s["lon"]
            for i, h in enumerate(headers):
                if h in s.get("fuels", {}):
                    row[i] = s["fuels"][h]
            data.append(row)
        return {"headers": headers, "data": data}

    def test_fetch_filters_bbox(self, monkeypatch):
        """Станции вне bbox Иваново отфильтровываются."""
        stations = [
            {"id": 1, "brand": "Лукойл", "lat": 57.0, "lon": 40.97,
             "fuels": {"Ai92": 1, "Ai95": 1}},
            {"id": 2, "brand": "Shell", "lat": 55.0, "lon": 37.0,
             "fuels": {"Ai92": 1}},
        ]
        payload = self._mock_cardoil_json(stations)

        mock_resp = MagicMock()
        mock_resp.json.return_value = payload
        mock_resp.raise_for_status = MagicMock()

        mock_client = MagicMock()
        mock_client.get.return_value = mock_resp
        mock_client.__enter__ = MagicMock(return_value=mock_client)
        mock_client.__exit__ = MagicMock(return_value=False)

        monkeypatch.setattr(httpx, "Client", lambda **kw: mock_client)

        result = cardoil_loader.fetch_cardoil_points()
        assert len(result) == 1
        assert result[0]["brand"] == "Лукойл"

    def test_fetch_skips_no_fuels(self, monkeypatch):
        """Станция без топлива (все 0) — не включается."""
        stations = [
            {"id": 3, "brand": "Пустая", "lat": 57.0, "lon": 40.97,
             "fuels": {}},
        ]
        payload = self._mock_cardoil_json(stations)

        mock_resp = MagicMock()
        mock_resp.json.return_value = payload
        mock_resp.raise_for_status = MagicMock()

        mock_client = MagicMock()
        mock_client.get.return_value = mock_resp
        mock_client.__enter__ = MagicMock(return_value=mock_client)
        mock_client.__exit__ = MagicMock(return_value=False)

        monkeypatch.setattr(httpx, "Client", lambda **kw: mock_client)

        result = cardoil_loader.fetch_cardoil_points()
        assert len(result) == 0

    def test_enrich_matches_by_brand_and_distance(self, db_session, monkeypatch):
        """Обогащение обновляет fuel_types станции russiabase по ближайшей card-oil."""
        st = Station(poiid="rb1", brand="Лукойл", name="Л №1",
                     lat=57.0, lon=40.97, fuel_types=["ai92"])
        db_session.add(st)
        db_session.commit()

        cardoil_points = [
            {"poiid": "cardoil_1", "brand": "Лукойл",
             "lat": 57.0001, "lon": 40.9701, "fuel_types": ["ai92", "ai95", "diesel"]},
        ]
        monkeypatch.setattr(cardoil_loader, "fetch_cardoil_points", lambda bbox=None: cardoil_points)

        stats = cardoil_loader.enrich_availability(db_session)
        assert stats["matched"] == 1
        assert stats["availability_updated"] == 1

        db_session.refresh(st)
        assert "ai95" in st.fuel_types
        assert "diesel" in st.fuel_types

    def test_enrich_rejects_far_station(self, db_session, monkeypatch):
        """Станция card-oil дальше 150м не матчится."""
        st = Station(poiid="rb2", brand="Лукойл", name="Л №2",
                     lat=57.0, lon=40.97, fuel_types=["ai92"])
        db_session.add(st)
        db_session.commit()

        cardoil_points = [
            {"poiid": "cardoil_2", "brand": "Лукойл",
             "lat": 57.01, "lon": 41.0, "fuel_types": ["ai92", "ai95"]},
        ]
        monkeypatch.setattr(cardoil_loader, "fetch_cardoil_points", lambda bbox=None: cardoil_points)

        stats = cardoil_loader.enrich_availability(db_session)
        assert stats["matched"] == 0

        db_session.refresh(st)
        assert st.fuel_types == ["ai92"]


# ===== gdebenz =====

class TestGdebenz:
    def test_load_creates_avail_and_reports(self, db_session, monkeypatch):
        """ГдеБЕНЗ станция со статусом 'no' создаёт FuelReport(out_of_stock)."""
        st = Station(poiid="rb10", osm_id=12345, brand="Лукойл", name="Л №10",
                     lat=57.0, lon=40.97, fuel_types=["ai92", "ai95"])
        db_session.add(st)
        db_session.commit()

        gdebenz_data = {
            "stations": [{
                "osm_id": 99999,  # другой osm_id — матч по координатам
                "lat": 57.0001, "lon": 40.9701,
                "status": "no", "confirmed": True, "confirmations": 3,
                "last_at": "2026-07-20 10:00:00",
                "name": "Лукойл", "brand": "Лукойл",
            }]
        }

        from app.services import gdebenz_loader
        monkeypatch.setattr(gdebenz_loader, "_fetch_nearby", lambda lat, lon, attempts=1: gdebenz_data)

        result = gdebenz_loader.load_gdebenz(db_session)
        assert result["no_fuel"] >= 1

        reports = db_session.query(FuelReport).filter_by(source="gdebenz").all()
        assert len(reports) > 0
        assert all(r.status == "out_of_stock" for r in reports)

        avails = db_session.query(StationAvail).filter_by(source="gdebenz").all()
        assert len(avails) >= 1
        assert avails[0].state == "no"

    def test_load_empty_response_preserves_data(self, db_session, monkeypatch):
        """Пустой ответ ГдеБЕНЗ не стирает существующие отчёты."""
        st = Station(poiid="rb11", brand="Тест", name="Тест",
                     lat=57.0, lon=40.97, fuel_types=["ai92"])
        db_session.add(st)
        db_session.flush()
        db_session.add(FuelReport(station_id=st.id, fuel_type="ai92",
                                  status="out_of_stock", source="gdebenz"))
        db_session.commit()

        from app.services import gdebenz_loader
        monkeypatch.setattr(gdebenz_loader, "_fetch_nearby",
                            lambda lat, lon, attempts=1: {"stations": []})

        result = gdebenz_loader.load_gdebenz(db_session)
        assert result["checked"] == 0

        # старый отчёт НЕ удалён
        assert db_session.query(FuelReport).filter_by(source="gdebenz").count() == 1


# ===== brands =====

class TestBrands:
    @pytest.mark.parametrize("raw,expected", [
        ("Лукойл", "Лукойл"),
        ("ЛУКОЙЛ", "Лукойл"),
        ("ООО Лукойл", "Лукойл"),
        ('ООО "Газпромнефть"', "Газпромнефть"),
        ("ОАО ТД Опти", "Опти"),
        ("Газпром Нефть", "Газпромнефть"),
        ("АЗС Татнефть №5", "Татнефть"),
        (None, None),
        ("", None),
        ('"""', '"""'),  # мусор из кавычек — возвращает as-is
    ])
    def test_normalize(self, raw, expected):
        assert normalize_brand(raw) == expected


# ===== community chat fuel detection =====

class TestChatFuelDetect:
    @pytest.mark.parametrize("msg,expected", [
        ("где есть 95", "ai95"),
        ("АИ-92 рядом", "ai92"),
        ("сколько стоит дизель", "diesel"),
        ("газ пропан метан", "gas"),
        ("где 98-й", "ai98"),
        ("где бензин", None),
    ])
    def test_detect_fuel(self, msg, expected):
        from app.routers.community import _detect_fuel
        assert _detect_fuel(msg.lower()) == expected

    @pytest.mark.parametrize("msg,expected", [
        ("где нет топлива", "no"),
        ("кончился бензин", "no"),
        ("где очереди", "queue"),
        ("где мало", "low"),
        ("где есть", "yes"),
        ("", "yes"),
    ])
    def test_detect_state(self, msg, expected):
        from app.routers.community import _detect_state
        assert _detect_state(msg.lower()) == expected
