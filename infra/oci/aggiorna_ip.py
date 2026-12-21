"""Tiene l'allowlist della 443 (e della 6443) al passo con l'IP di casa.

La NSG di OCI apre la 443 e la 6443 solo verso `allowlist_cidrs` (un /32).
Quando il provider cambia l'IP pubblico, OCI scarta i pacchetti in silenzio e
l'app «resta appesa» (CLAUDE.md, «L'app non si apre da casa»). Questo script
gira sul PC dell'utente (Utilita' di pianificazione, una volta al giorno e
all'accesso) e, se l'IP e' cambiato:

1. aggiorna IN PLACE la sorgente delle due regole della NSG via API OCI —
   stessi id, nessuna regola distrutta, niente Docker ne' Terraform;
2. riscrive `allowlist_cidrs` in `infra/terraform/terraform.tfvars`, cosi'
   il prossimo `terraform plan` (che rilegge le regole) non vede differenze.

Le regole si trovano per ID dallo stato Terraform locale, non per
descrizione: un'altra regola con la stessa porta non viene mai toccata.

L'IP si accetta solo se DUE servizi diversi rispondono uguale: una risposta
sbagliata chiuderebbe fuori l'utente dalla sua app, cioe' il guasto che lo
script esiste per evitare. Senza rete o con risposte diverse non fa niente.

Uso:  python infra/oci/aggiorna_ip.py [--prova]
      (--prova: dice cosa farebbe, senza toccare nulla)
Log:  ~/.finance-alert/aggiorna-ip.log
Dipendenze: il pacchetto `oci`, nell'ambiente creato da `installa_aggiorna_ip.ps1`.
"""
from __future__ import annotations

import ipaddress
import json
import re
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

RADICE = Path(__file__).resolve().parents[2]
TFVARS = RADICE / "infra" / "terraform" / "terraform.tfvars"
TFSTATE = RADICE / "infra" / "terraform" / "terraform.tfstate"
REGOLE = ("https_ingress", "api_ingress")
SERVIZI_IP = ("https://api.ipify.org", "https://ipv4.icanhazip.com", "https://checkip.amazonaws.com")
LOG = Path.home() / ".finance-alert" / "aggiorna-ip.log"
RIGA_TFVARS = re.compile(r'^(allowlist_cidrs\s*=\s*)\[.*\]\s*$', re.MULTILINE)


def scrivi_log(msg: str) -> None:
    LOG.parent.mkdir(parents=True, exist_ok=True)
    riga = f"{datetime.now():%Y-%m-%d %H:%M:%S}  {msg}"
    print(riga)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(riga + "\n")
    # Il log non cresce senza limite: si tengono le ultime 500 righe.
    righe = LOG.read_text(encoding="utf-8").splitlines()
    if len(righe) > 1000:
        LOG.write_text("\n".join(righe[-500:]) + "\n", encoding="utf-8")


def _chiedi(url: str) -> str | None:
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            testo = r.read().decode().strip()
        return str(ipaddress.IPv4Address(testo))
    except Exception:  # noqa: BLE001 — un servizio giu' e' un voto in meno, non un errore
        return None


def ip_pubblico() -> str | None:
    """L'IP se almeno due servizi concordano, altrimenti None."""
    voti: dict[str, int] = {}
    for url in SERVIZI_IP:
        ip = _chiedi(url)
        if ip:
            voti[ip] = voti.get(ip, 0) + 1
            if voti[ip] >= 2:
                return ip
    return None


def regole_dallo_stato() -> tuple[str, dict[str, str]]:
    """(id della NSG, {nome: id della regola}) dallo stato Terraform."""
    stato = json.loads(TFSTATE.read_text(encoding="utf-8"))
    nsg, ids = None, {}
    for r in stato["resources"]:
        if r["type"] == "oci_core_network_security_group_security_rule" and r["name"] in REGOLE:
            a = r["instances"][0]["attributes"]
            ids[r["name"]] = a["id"]
            nsg = a["network_security_group_id"]
    if nsg is None or set(ids) != set(REGOLE):
        raise RuntimeError(f"regole {REGOLE} non trovate in {TFSTATE}")
    return nsg, ids


def aggiorna_tfvars(cidr: str) -> bool:
    testo = TFVARS.read_text(encoding="utf-8")
    nuovo, n = RIGA_TFVARS.subn(lambda m: f'{m.group(1)}["{cidr}"]', testo)
    if n != 1:
        raise RuntimeError(f"allowlist_cidrs non trovata (o ripetuta) in {TFVARS}")
    if nuovo != testo:
        TFVARS.write_text(nuovo, encoding="utf-8")
        return True
    return False


def aggiorna_nsg(nsg: str, ids: dict[str, str], cidr: str, prova: bool) -> list[str]:
    """Riporta la sorgente delle regole a `cidr`; rende i nomi cambiati."""
    import oci  # noqa: PLC0415 — solo qui: il resto dello script gira senza

    cfg = oci.config.from_file()
    rete = oci.core.VirtualNetworkClient(cfg)
    attuali = {r.id: r for r in oci.pagination.list_call_get_all_results(
        rete.list_network_security_group_security_rules, nsg).data}
    da_cambiare = []
    for nome, rid in ids.items():
        r = attuali.get(rid)
        if r is None:
            raise RuntimeError(f"la regola {nome} ({rid}) non esiste piu' nella NSG")
        if r.source != cidr:
            da_cambiare.append((nome, r))
    if da_cambiare and not prova:
        m = oci.core.models
        dettagli = [m.UpdateSecurityRuleDetails(
            id=r.id, direction=r.direction, protocol=r.protocol, source=cidr, source_type=r.source_type,
            description=r.description, is_stateless=r.is_stateless, tcp_options=r.tcp_options,
        ) for _n, r in da_cambiare]
        rete.update_network_security_group_security_rules(
            nsg, m.UpdateNetworkSecurityGroupSecurityRulesDetails(security_rules=dettagli))
    return [f"{n} ({r.source} -> {cidr})" for n, r in da_cambiare]


def main() -> int:
    prova = "--prova" in sys.argv
    ip = ip_pubblico()
    if ip is None:
        scrivi_log("IP pubblico non determinato (rete assente o servizi in disaccordo): nessuna modifica")
        return 0
    cidr = f"{ip}/32"
    try:
        nsg, ids = regole_dallo_stato()
        cambiate = aggiorna_nsg(nsg, ids, cidr, prova)
        tfvars = False if prova else aggiorna_tfvars(cidr)
    except Exception as e:  # noqa: BLE001 — si scrive e si riprova al giro dopo
        scrivi_log(f"ERRORE: {e}")
        return 1
    if cambiate or tfvars:
        scrivi_log(("[prova] " if prova else "") + f"IP {ip}: " + (", ".join(cambiate) or "NSG gia' a posto")
                   + ("; tfvars aggiornato" if tfvars else ""))
    elif prova:
        scrivi_log(f"[prova] IP {ip}: tutto gia' a posto")
    return 0


if __name__ == "__main__":
    sys.exit(main())
