#!/usr/bin/env python3
"""
===============================================================================
SOLO & COMPANHIA — AGENTE ESCUTADOR DO BOT ERP (PC DO LABORATÓRIO -> SUPABASE)
===============================================================================
Fica rodando em segundo plano no computador do laboratório e recebe disparos
feitos pelo Hub web (index.html) ou pelos 10 módulos de laudo via tabela
`public.bot_solicitacoes` no Supabase — sem precisar abrir portas no roteador.

Fluxo a cada solicitação recebida:
  1. Atualiza heartbeat em `public.bot_agentes` (mostra Online/Executando no site)
  2. Executa o seu bot próprio configurado em `ERP_BOT_COMMAND` (no .env),
     passando o tipo de laudo e filtros por variáveis de ambiente e/ou argumentos
  3. Se o seu bot gerar planilhas (.xlsx/.xlsm/.csv) na pasta `PASTA_EXPORTACAO_ERP`,
     este agente sincroniza automaticamente APENAS os cadastros
     (clientes, propriedades, pedidos e identificação das amostras) no Supabase
     usando `sync_erp_supabase.py` — nunca altera teores nem laudos emitidos!
  4. Grava o resultado (inseridas, atualizadas, erros e log) em `bot_solicitacoes`

Uso:
  python bot_listener.py             # Loop contínuo (modo serviço)
  python bot_listener.py --once      # Processa 1 solicitação pendente e encerra
===============================================================================
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv

# Importa o sincronizador oficial do mesmo diretório
sys.path.insert(0, str(Path(__file__).resolve().parent))
from sync_erp_supabase import SupabaseRestSync, parse_erp_file  # noqa: E402

load_dotenv(Path(__file__).with_name(".env"))

VERSION = "1.1.0"
DEFAULT_LAB_AGENT_DIR = r"C:\Users\comer\OneDrive\Documentos\Automações-sistema"
ALLOWED_TIPOS = {
    "todos", "foliar_dris", "solo", "foliar", "bioas", "peciolo",
    "corrosao", "graos", "adubo", "bromatologia", "sugestao"
}
SAFE_FILTER_RE = re.compile(r"^[A-Za-z0-9/_.\- ]{0,40}$")
SUPPORTED_EXTS = (".xlsx", ".xlsm", ".csv")


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def sanitize_filter(val: Optional[str]) -> str:
    if not val:
        return ""
    s = str(val).strip()
    if not SAFE_FILTER_RE.match(s):
        raise ValueError(f"Filtro contém caracteres não permitidos: {s!r}")
    return s


def send_heartbeat(syncer: SupabaseRestSync, agent_id: str, hostname: str, status: str, detalhes: Optional[Dict[str, Any]] = None) -> None:
    try:
        syncer._req(
            "POST",
            "bot_agentes",
            params={"on_conflict": "agente_id"},
            extra_headers={"Prefer": "resolution=merge-duplicates"},
            json_body={
                "agente_id": agent_id,
                "hostname": hostname,
                "status": status,
                "versao": VERSION,
                "ultimo_ping": utc_now_iso(),
                "detalhes": detalhes or {},
            },
        )
    except Exception as exc:
        print(f"[WARN] Falha ao enviar heartbeat: {exc}", file=sys.stderr)


def patch_job(syncer: SupabaseRestSync, job_id: str, fields: Dict[str, Any]) -> None:
    syncer._req("PATCH", "bot_solicitacoes", params={"id": f"eq.{job_id}"}, json_body=fields)


def fetch_next_pending_job(syncer: SupabaseRestSync) -> Optional[Dict[str, Any]]:
    rows = syncer._req(
        "GET",
        "bot_solicitacoes",
        params={
            "select": "*",
            "status": "eq.pendente",
            "order": "solicitado_em.asc",
            "limit": "1",
        },
    )
    return rows[0] if rows else None


def snapshot_output_dir(output_dir: Path) -> Dict[Path, float]:
    if not output_dir.exists():
        return {}
    snap: Dict[Path, float] = {}
    for p in output_dir.iterdir():
        if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS and not p.name.startswith("~$"):
            try:
                snap[p] = p.stat().st_mtime
            except OSError:
                pass
    return snap


def build_bot_argv(cmd_template: str, context: Dict[str, str]) -> List[str]:
    """
    Expande placeholders seguros no comando configurado no .env:
      {tipo_laudo}, {pedido}, {lab}, {dias}, {output_dir}
    Sem usar shell=True (evita injeção de comandos).
    """
    raw_tokens = shlex.split(cmd_template, posix=(os.name != "nt"))
    resolved: List[str] = []
    for tok in raw_tokens:
        out = tok
        for key, val in context.items():
            out = out.replace("{" + key + "}", val)
        # Remove aspas externas que o shlex em modo Windows pode preservar
        if len(out) >= 2 and out[0] == out[-1] and out[0] in ('"', "'"):
            out = out[1:-1]
        resolved.append(out)
    return resolved


def run_external_erp_bot(
    cmd_template: str,
    tipo_laudo: str,
    filtro_pedido: str,
    filtro_lab: str,
    periodo_dias: int,
    output_dir: Path,
    timeout_sec: int,
) -> Tuple[int, str, str]:
    context = {
        "tipo_laudo": tipo_laudo,
        "pedido": filtro_pedido,
        "lab": filtro_lab,
        "dias": str(periodo_dias),
        "output_dir": str(output_dir),
    }
    argv = build_bot_argv(cmd_template, context)
    env = os.environ.copy()
    env.update({
        "BOT_TIPO_LAUDO": tipo_laudo,
        "BOT_FILTRO_PEDIDO": filtro_pedido,
        "BOT_FILTRO_LAB": filtro_lab,
        "BOT_PERIODO_DIAS": str(periodo_dias),
        "BOT_OUTPUT_DIR": str(output_dir),
    })

    print(f"  [BOT] Executando: {argv}")
    proc = subprocess.run(
        argv,
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        shell=False,
    )
    return proc.returncode, (proc.stdout or "").strip(), (proc.stderr or "").strip()


def run_lab_agent_native(
    lab_agent_dir: Path,
    periodo_dias: int,
    refresh_cache: bool,
    timeout_sec: int,
) -> Tuple[Optional[Path], List[str]]:
    """
    Executa diretamente o LabAgent (C:\\Users\\comer\\OneDrive\\Documentos\\Automações-sistema)
    usando o seu próprio venv Python e cwd=lab_agent_dir, sem alterar nenhum arquivo do projeto RPA.
    """
    venv_py = lab_agent_dir / "venv" / "Scripts" / "python.exe"
    if not venv_py.exists():
        venv_py = lab_agent_dir / "venv" / "bin" / "python"
    python_exe = str(venv_py) if venv_py.exists() else sys.executable

    runner_code = (
        "import os, sys\n"
        "from pathlib import Path\n"
        "from config import load_config\n"
        "from scraper import LabAgent\n"
        "days = int(os.environ.get('BOT_PERIODO_DIAS', '7'))\n"
        "refresh = os.environ.get('BOT_REFRESH_CACHE', '0') == '1'\n"
        "cfg = load_config(Path('.env'))\n"
        "with LabAgent(cfg) as agent:\n"
        "    res = agent.run(days=days, enrich=True, refresh_cache=refresh, export_json=True)\n"
        "excel_path = res if isinstance(res, Path) else res.excel_path\n"
        "print('LAB_AGENT_EXCEL_PATH=' + str(excel_path))\n"
        "if not isinstance(res, Path):\n"
        "    print(f'LAB_AGENT_SUMMARY=amostras:{res.enriched_rows}/{res.total_rows} pedidos:{res.unique_orders} http:{res.fetched_orders} cache:{res.cached_orders} falhas:{len(res.failed_orders)}')\n"
    )

    env = os.environ.copy()
    env["BOT_PERIODO_DIAS"] = str(max(1, int(periodo_dias)))
    env["BOT_REFRESH_CACHE"] = "1" if refresh_cache else "0"
    env["PYTHONUTF8"] = "1"

    print(f"  [LabAgent] Executando via {python_exe} (days={periodo_dias}, refresh_cache={refresh_cache})...")
    proc = subprocess.run(
        [python_exe, "-c", runner_code],
        cwd=str(lab_agent_dir),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout_sec,
        shell=False,
    )

    logs: List[str] = []
    excel_path: Optional[Path] = None
    for line in (proc.stdout or "").splitlines():
        if line.startswith("LAB_AGENT_EXCEL_PATH="):
            excel_path = Path(line.split("=", 1)[1].strip())
        else:
            logs.append(line)
    if proc.stderr:
        logs.extend(["[STDERR] " + l for l in proc.stderr.splitlines()[-12:]])
    if proc.returncode != 0:
        raise RuntimeError(f"LabAgent encerrou com código {proc.returncode}. Verifique logs/agent.log na pasta do bot.")
    return excel_path, logs[-25:]


def sync_files_to_supabase(
    syncer: SupabaseRestSync,
    files: List[Path],
    tipo_laudo: str,
    filtro_pedido: str,
    filtro_lab: str,
    move_processed: bool,
    filter_by_tipo_laudo: bool = False,
) -> Tuple[int, int, int, List[str]]:
    inserted = updated = errors = 0
    logs: List[str] = []
    fallback_tipo = os.getenv("TIPO_LAUDO_PADRAO", "solo") if tipo_laudo == "todos" else tipo_laudo

    for fpath in files:
        logs.append(f"Processando planilha: {fpath.name}")
        records = parse_erp_file(fpath, fallback_tipo)

        # Aplica filtros opcionais quando solicitados no Hub / Laudo
        if filtro_pedido:
            fp = filtro_pedido.lower()
            records = [r for r in records if fp in str(r.get("numero_pedido", "")).lower()]
        if filtro_lab:
            fl = filtro_lab.lower()
            records = [r for r in records if fl in str(r.get("numero_lab", "")).lower()]
        if filter_by_tipo_laudo and tipo_laudo != "todos":
            matched = [r for r in records if r.get("tipo_laudo") == tipo_laudo]
            # Se um laudo específico foi solicitado (ex.: foliar_dris vs foliar), permite casar foliar_dris/foliar quando serviço genérico
            if not matched and tipo_laudo == "foliar_dris":
                matched = [r for r in records if r.get("tipo_laudo") in ("foliar_dris", "foliar")]
                for r in matched:
                    r["tipo_laudo"] = "foliar_dris"
            elif not matched and tipo_laudo == "peciolo":
                matched = [r for r in records if "PECIOLO" in str((r.get("metadados_extras_json") or {}).get("tipo_portal") or "").upper()]
                for r in matched:
                    r["tipo_laudo"] = "peciolo"
            logs.append(f"Filtrado para tipo '{tipo_laudo}': {len(matched)}/{len(records)} amostras compatíveis.")
            records = matched

        for rec in records:
            if tipo_laudo != "todos" and not rec.get("tipo_laudo"):
                rec["tipo_laudo"] = tipo_laudo
            try:
                action = syncer.upsert_record(rec)
                if action == "inserted":
                    inserted += 1
                else:
                    updated += 1
            except Exception as exc:
                errors += 1
                logs.append(f"ERRO Lab #{rec.get('numero_lab')}: {exc}")

        if move_processed and fpath.exists():
            proc_dir = fpath.parent / "processados"
            proc_dir.mkdir(exist_ok=True)
            stamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
            shutil.move(str(fpath), str(proc_dir / f"{fpath.stem}_{stamp}{fpath.suffix}"))

    return inserted, updated, errors, logs


def execute_job(syncer: SupabaseRestSync, job: Dict[str, Any], agent_id: str, hostname: str) -> None:
    job_id = job["id"]
    tipo_laudo = str(job.get("tipo_laudo") or "todos").strip()
    if tipo_laudo not in ALLOWED_TIPOS:
        patch_job(syncer, job_id, {
            "status": "erro",
            "mensagem_status": f"Tipo de laudo inválido: {tipo_laudo}",
            "finalizado_em": utc_now_iso(),
        })
        return

    try:
        filtro_pedido = sanitize_filter(job.get("filtro_pedido"))
        filtro_lab = sanitize_filter(job.get("filtro_lab"))
        periodo_dias = int(job.get("periodo_dias") or 7)
    except Exception as exc:
        patch_job(syncer, job_id, {
            "status": "erro",
            "mensagem_status": f"Parâmetros inválidos: {exc}",
            "finalizado_em": utc_now_iso(),
        })
        return

    print(f"\n[{dt.datetime.now().strftime('%H:%M:%S')}] Nova solicitação #{job_id[:8]} | tipo={tipo_laudo} | pedido={filtro_pedido or '-'} | lab={filtro_lab or '-'} | dias={periodo_dias}")

    send_heartbeat(syncer, agent_id, hostname, "executando", {"job_id": job_id, "tipo_laudo": tipo_laudo})
    patch_job(syncer, job_id, {
        "status": "em_execucao",
        "iniciado_em": utc_now_iso(),
        "mensagem_status": f"Executando bot no computador {hostname}...",
    })

    lab_agent_dir_str = os.getenv("LAB_AGENT_DIR", DEFAULT_LAB_AGENT_DIR).strip()
    lab_agent_dir = Path(lab_agent_dir_str) if lab_agent_dir_str else None
    cmd_template = os.getenv("ERP_BOT_COMMAND", "").strip()
    output_dir = Path(os.getenv("PASTA_EXPORTACAO_ERP", ".")).expanduser()
    writes_db_directly = os.getenv("ERP_BOT_WRITES_DB_DIRECTLY", "false").strip().lower() in ("1", "true", "sim", "yes")
    timeout_sec = int(os.getenv("ERP_BOT_TIMEOUT_SECONDS", "600"))
    move_processed = os.getenv("MOVER_PLANILHAS_PROCESSADAS", "true").strip().lower() in ("1", "true", "sim", "yes")

    logs: List[str] = []
    inserted = updated = errors = 0

    try:
        # MODO 1 (Preferencial): Integração nativa direta com o LabAgent (Automações-sistema)
        if not cmd_template and lab_agent_dir and (lab_agent_dir / "scraper.py").exists():
            patch_job(syncer, job_id, {
                "mensagem_status": f"Acessando portal Solo & Cia via LabAgent ({periodo_dias} dias)...",
            })
            refresh_cache = bool(filtro_pedido or filtro_lab)
            excel_path, agent_logs = run_lab_agent_native(
                lab_agent_dir=lab_agent_dir,
                periodo_dias=periodo_dias,
                refresh_cache=refresh_cache,
                timeout_sec=timeout_sec,
            )
            logs.extend(agent_logs)
            if not excel_path or not excel_path.exists():
                raise RuntimeError("LabAgent concluiu mas o arquivo Excel enriquecido não foi encontrado.")

            patch_job(syncer, job_id, {
                "mensagem_status": f"Gravando pedidos e amostras de {excel_path.name} no banco...",
            })
            # Não move o arquivo da pasta downloads/ do LabAgent para preservar histórico dele
            ins, upd, errs, sync_logs = sync_files_to_supabase(
                syncer=syncer,
                files=[excel_path],
                tipo_laudo=tipo_laudo,
                filtro_pedido=filtro_pedido,
                filtro_lab=filtro_lab,
                move_processed=False,
                filter_by_tipo_laudo=(tipo_laudo != "todos"),
            )
            inserted += ins
            updated += upd
            errors += errs
            logs.extend(sync_logs)
            msg = f"LabAgent concluído ({excel_path.name})."
        else:
            before_snap = snapshot_output_dir(output_dir)

            if cmd_template:
                rc, stdout, stderr = run_external_erp_bot(
                    cmd_template=cmd_template,
                    tipo_laudo=tipo_laudo,
                    filtro_pedido=filtro_pedido,
                    filtro_lab=filtro_lab,
                    periodo_dias=periodo_dias,
                    output_dir=output_dir,
                    timeout_sec=timeout_sec,
                )
                if stdout:
                    logs.extend(stdout.splitlines()[-20:])
                if stderr:
                    logs.extend(["[STDERR] " + line for line in stderr.splitlines()[-10:]])
                if rc != 0:
                    raise RuntimeError(f"Bot retornou código {rc}. Verifique os detalhes no log.")
            else:
                logs.append("Nenhum bot configurado — sincronizando planilhas presentes na PASTA_EXPORTACAO_ERP.")

            if not writes_db_directly:
                after_snap = snapshot_output_dir(output_dir)
                if cmd_template:
                    target_files = [
                        p for p, mtime in sorted(after_snap.items())
                        if p not in before_snap or mtime > before_snap[p]
                    ]
                    if not target_files and after_snap:
                        target_files = sorted(after_snap.keys(), key=lambda p: after_snap[p], reverse=True)[:5]
                else:
                    target_files = sorted(after_snap.keys())

                if target_files:
                    patch_job(syncer, job_id, {
                        "mensagem_status": f"Sincronizando {len(target_files)} planilha(s) no Supabase...",
                    })
                    ins, upd, errs, sync_logs = sync_files_to_supabase(
                        syncer=syncer,
                        files=target_files,
                        tipo_laudo=tipo_laudo,
                        filtro_pedido=filtro_pedido,
                        filtro_lab=filtro_lab,
                        move_processed=move_processed,
                        filter_by_tipo_laudo=(tipo_laudo != "todos"),
                    )
                    inserted += ins
                    updated += upd
                    errors += errs
                    logs.extend(sync_logs)
                    msg = f"Banco atualizado via {len(target_files)} arquivo(s)."
                else:
                    msg = "Bot executado, porém nenhuma planilha nova foi encontrada na pasta de exportação."
            else:
                msg = "Bot executado com gravação direta no banco."

        patch_job(syncer, job_id, {
            "status": "concluido",
            "mensagem_status": msg,
            "total_inseridas": inserted,
            "total_atualizadas": updated,
            "total_erros": errors,
            "log_detalhes": logs[-40:],
            "finalizado_em": utc_now_iso(),
        })
        print(f"  [OK] Solicitação #{job_id[:8]} concluída: +{inserted} novas | ~{updated} atualizadas | !{errors} erros")

    except Exception as exc:
        err_msg = str(exc)
        logs.append(f"[ERRO] {err_msg}")
        patch_job(syncer, job_id, {
            "status": "erro",
            "mensagem_status": err_msg[:400],
            "total_inseridas": inserted,
            "total_atualizadas": updated,
            "total_erros": errors + 1,
            "log_detalhes": logs[-40:],
            "finalizado_em": utc_now_iso(),
        })
        print(f"  [ERRO] Solicitação #{job_id[:8]}: {err_msg}", file=sys.stderr)
    finally:
        send_heartbeat(syncer, agent_id, hostname, "online", {"ultimo_job": job_id})


def main() -> int:
    parser = argparse.ArgumentParser(description="Agente escutador do Bot ERP no PC do laboratório.")
    parser.add_argument("--once", action="store_true", help="Processa no máximo 1 solicitação pendente e encerra.")
    args = parser.parse_args()

    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        print("ERRO: Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY em bot_integracao/.env", file=sys.stderr)
        return 1

    hostname = socket.gethostname()
    agent_id = os.getenv("BOT_AGENT_ID", hostname).strip() or hostname
    poll_sec = max(2, int(os.getenv("BOT_POLL_SEGUNDOS", "3")))
    heartbeat_sec = 20

    syncer = SupabaseRestSync(url, key)
    stop_flag = False

    def _handle_stop(signum, frame):
        nonlocal stop_flag
        stop_flag = True

    signal.signal(signal.SIGINT, _handle_stop)
    signal.signal(signal.SIGTERM, _handle_stop)

    print(f"==================================================================")
    print(f" Solo & Companhia — Agente Bot ERP v{VERSION}")
    print(f" Agente: {agent_id} ({hostname})")
    print(f" LabAgent RPA: {os.getenv('LAB_AGENT_DIR', DEFAULT_LAB_AGENT_DIR)}")
    print(f" Comando custom: {os.getenv('ERP_BOT_COMMAND', '(usando LabAgent nativo)')}")
    print(f" Aguardando solicitações do site... (Ctrl+C para encerrar)")
    print(f"==================================================================")

    send_heartbeat(syncer, agent_id, hostname, "online", {"pid": os.getpid()})
    last_hb = time.monotonic()

    try:
        while not stop_flag:
            now = time.monotonic()
            if now - last_hb >= heartbeat_sec:
                send_heartbeat(syncer, agent_id, hostname, "online", {"pid": os.getpid()})
                last_hb = now

            try:
                job = fetch_next_pending_job(syncer)
                if job:
                    execute_job(syncer, job, agent_id, hostname)
                    last_hb = time.monotonic()
                    if args.once:
                        break
                    continue
            except Exception as exc:
                print(f"[WARN] Erro ao consultar fila: {exc}", file=sys.stderr)

            if args.once:
                print("Nenhuma solicitação pendente na fila.")
                break

            time.sleep(poll_sec)
    finally:
        send_heartbeat(syncer, agent_id, hostname, "offline", {"encerrado_em": utc_now_iso()})
        print("Agente encerrado com segurança.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
