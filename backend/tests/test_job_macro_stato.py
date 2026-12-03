"""Il job notturno delle serie macro di stato (2026-12-03)."""
from app.scheduler.jobs import macro_stato


def test_il_job_esegue_lo_script(monkeypatch):
    chiamate = []
    monkeypatch.setattr(macro_stato.backfill_macro_history, "run", lambda: chiamate.append(1))
    macro_stato.run_aggiorna_macro_stato()
    assert chiamate == [1]


def test_un_guasto_di_fred_non_ferma_lo_scheduler(monkeypatch):
    def guasto():
        raise RuntimeError("FRED giu'")
    monkeypatch.setattr(macro_stato.backfill_macro_history, "run", guasto)
    macro_stato.run_aggiorna_macro_stato()   # non solleva
