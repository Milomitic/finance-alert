"""Aggregate model imports so Alembic sees them."""
from app.models.alert import Alert
from app.models.ampiezza_giornaliera import AmpiezzaGiornaliera
from app.models.archivio_non_prezzo import ArchivioNonPrezzo
from app.models.catalog_log import CatalogRefreshLog
from app.models.costo_tipico import CostoTipico
from app.models.esito_orizzonte import EsitoOrizzonte
from app.models.etoro import (
    EtoroCatalogo,
    EtoroConto,
    EtoroOperazione,
    EtoroPatrimonioGiorno,
    EtoroPosizione,
    EtoroPuntoIntraday,
    EtoroStrumento,
)
from app.models.fetch_cache import FetchCache
from app.models.index import Index, StockIndex
from app.models.institutional import (
    CusipTickerMap,
    Institutional,
    InstitutionalFiling,
    InstitutionalHolding,
)
from app.models.kpi_snapshot import KpiSnapshot
from app.models.macro import MacroConsenso, MacroObservation, MacroReleaseDate, MacroSeries
from app.models.market_snapshot import MarketSnapshot
from app.models.modello_ombra import ModelloOmbra
from app.models.nota_titolo import NotaTitolo
from app.models.novita_notificata import NovitaNotificata
from app.models.ohlcv import OhlcvDaily
from app.models.plan_outcome import PlanOutcome
from app.models.plan_outcome_ombra import PlanOutcomeOmbra
from app.models.position import Position
from app.models.preferito import Preferito, PreferitoEscluso
from app.models.price_alert import PriceAlert
from app.models.revoked_session import RevokedSession
from app.models.scan_run import ScanRun
from app.models.score_history import ScoreHistory
from app.models.signal_candidate import SignalCandidate
from app.models.signal_outcome import SignalOutcome
from app.models.stock import Stock
from app.models.stock_drawing import StockDrawing
from app.models.stock_metrics import StockMetrics
from app.models.stock_score import StockScore
from app.models.stock_setup import StockSetup
from app.models.studio import StudioSalvato, StudioTentativo
from app.models.technical_score import TechnicalScore
from app.models.trimestrali_storiche import TrimestraleStorica
from app.models.user import User
from app.models.uso_pagina import UsoPagina
from app.models.visita_cruscotto import VisitaCruscotto

__all__ = [
    "User",
    "Stock",
    "StockDrawing",
    "StockMetrics",
    "StockScore",
    "TechnicalScore",
    "TrimestraleStorica",
    "Index",
    "StockIndex",
    "CatalogRefreshLog",
    "CostoTipico",
    "OhlcvDaily",
    "MarketSnapshot",
    "AmpiezzaGiornaliera",
    "Alert",
    "Position",
    "EtoroStrumento",
    "EtoroPosizione",
    "EtoroConto",
    "EtoroCatalogo",
    "EtoroPatrimonioGiorno",
    "EtoroPuntoIntraday",
    "EtoroOperazione",
    "PriceAlert",
    "PreferitoEscluso",
    "ScanRun",
    "StockSetup",
    "StudioSalvato",
    "StudioTentativo",
    "PlanOutcome",
    "PlanOutcomeOmbra",
    "SignalOutcome",
    "SignalCandidate",
    "EsitoOrizzonte",
    "ModelloOmbra",
    "ArchivioNonPrezzo",
    "ScoreHistory",
    "KpiSnapshot",
    "RevokedSession",
    "FetchCache",
    "MacroSeries",
    "MacroConsenso",
    "MacroObservation",
    "MacroReleaseDate",
    "Institutional",
    "InstitutionalFiling",
    "InstitutionalHolding",
    "CusipTickerMap",
    "UsoPagina",
    "VisitaCruscotto",
    "NotaTitolo",
    "NovitaNotificata",
    "Preferito",
]
