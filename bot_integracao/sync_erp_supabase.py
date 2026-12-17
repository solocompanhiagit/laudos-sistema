#!/usr/bin/env python3
"""
===============================================================================
SOLO & COMPANHIA — BOT DE SINCRONIZAÇÃO ERP (.xlsx / .csv) -> SUPABASE
===============================================================================
Lê planilhas exportadas pelo sistema/ERP do laboratório com clientes e
identificação das amostras e sincroniza com o banco Supabase sem duplicar
registros (dedupe por codigo_erp/nome, propriedade, numero_pedido e numero_lab).

Uso:
  1) Importar uma planilha específica:
     python sync_erp_supabase.py "C:\\caminho\\exportacao_erp.xlsx" --tipo foliar_dris

  2) Monitorar continuamente a pasta configurada no .env (modo bot):
     python sync_erp_supabase.py --watch
===============================================================================
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import os
import re
import shutil
import sys
import time
import unicodedata
from pathlib import Path
from typing import Any, Dict, List, Optional

import openpyxl
import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))


def normalize_header(val: Any) -> str:
    txt = "" if val is None else str(val)
    txt = unicodedata.normalize("NFD", txt)
    txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
    txt = re.sub(r"[^a-zA-Z0-9]+", " ", txt).strip().upper()
    return txt


def to_iso_date(val: Any) -> Optional[str]:
    if val is None or val == "":
        return None
    if isinstance(val, (dt.datetime, dt.date)):
        return val.strftime("%Y-%m-%d")
    s = str(val).strip()
    if not s or s in ("***", "-", "—"):
        return None
    m_iso = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m_iso:
        return f"{m_iso.group(1)}-{int(m_iso.group(2)):02d}-{int(m_iso.group(3)):02d}"
    m_br = re.match(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})", s)
    if m_br:
        year = m_br.group(3)
        if len(year) == 2:
            year = "20" + year
        return f"{year}-{int(m_br.group(2)):02d}-{int(m_br.group(1)):02d}"
    return None


def map_tipo_laudo(raw: str, fallback: str = "foliar_dris", servico: str = "") -> str:
    n_tipo = normalize_header(raw)
    n_serv = normalize_header(servico)
    comb = f"{n_serv} {n_tipo}".strip()
    if not comb:
        return fallback
    if "DRIS" in comb or "CND" in comb:
        return "foliar_dris"
    if "BIOAS" in comb or "ENZIM" in comb or "ARILSULF" in comb or "BETAGLIC" in comb:
        return "bioas"
    if "CORROSAO" in comb or "CORROSIV" in comb or "SOLO AMBIENTAL" in comb:
        return "corrosao"
    if "SUGEST" in comb or "RECOMEND" in comb:
        return "sugestao"
    if "BROMAT" in comb or "RACAO" in comb or "SILAGEM" in comb or "FORRAG" in comb:
        return "bromatologia"
    if any(k in comb for k in ("ADUBO", "FERTILIZ", "CORRETIV", "CALCARIO", "GESSO")):
        return "adubo"
    if "GRAO" in comb:
        return "graos"
    # No portal Solo & Cia, "Folha_Pecíolo" engloba foliar e pecíolo; diferenciar pelo serviço
    if "PECIOLO" in n_serv or "SEIVA" in comb:
        return "peciolo"
    if n_tipo == "PECIOLO" or (n_tipo and "PECIOLO" in n_tipo and "FOLHA" not in n_tipo):
        return "peciolo"
    if "FOLIAR" in comb or "FOLHA" in comb or "TECIDO" in comb:
        return "foliar"
    if "SOLO" in comb or "FERTILIDADE" in comb:
        return "solo"
    return fallback


def find_col(headers: List[str], candidates: List[str]) -> int:
    norm = [normalize_header(h) for h in headers]
    for c in candidates:
        nc = normalize_header(c)
        if nc in norm:
            return norm.index(nc)
    for c in candidates:
        nc = normalize_header(c)
        for idx, h in enumerate(norm):
            if nc in h:
                return idx
    return -1


def read_spreadsheet_rows(file_path: Path) -> List[List[Any]]:
    ext = file_path.suffix.lower()
    if ext == ".csv":
        with file_path.open("r", encoding="utf-8-sig", newline="") as f:
            sample = f.read(4096)
            f.seek(0)
            dialect = csv.Sniffer().sniff(sample, delimiters=";,\t")
            return list(csv.reader(f, dialect))

    wb = openpyxl.load_workbook(file_path, data_only=True, read_only=True)
    sheet_names = wb.sheetnames
    target = next(
        (n for n in sheet_names if "DADOS" in normalize_header(n) or "PEDIDO" in normalize_header(n)),
        sheet_names[0],
    )
    ws = wb[target]
    rows = [list(row) for row in ws.iter_rows(values_only=True)]
    wb.close()
    return rows


def parse_erp_file(file_path: Path, tipo_padrao: str) -> List[Dict[str, Any]]:
    rows = read_spreadsheet_rows(file_path)
    if len(rows) < 2:
        raise ValueError(f"Planilha '{file_path.name}' não contém linhas suficientes.")

    header_idx = 0
    for i in range(min(len(rows), 6)):
        joined = " | ".join(normalize_header(c) for c in rows[i])
        if any(k in joined for k in ("LAB", "CODIGO", "INTERESSADO", "CLIENTE", "PEDIDO")):
            header_idx = i
            break

    headers = ["" if c is None else str(c).strip() for c in rows[header_idx]]
    col = {
        "numero_lab": find_col(headers, ["Nº LABOR", "N LABOR", "NUMERO LAB", "LABOR", "LAB", "CODIGO", "COD AMOSTRA"]),
        "numero_pedido": find_col(headers, ["PEDIDO", "Nº PEDIDO", "N PEDIDO", "NUMERO PEDIDO", "OS", "LOTE"]),
        "codigo_erp": find_col(headers, ["COD CLIENTE", "CODIGO CLIENTE", "ID CLIENTE", "CODIGO ERP"]),
        "cliente_nome": find_col(headers, ["INTERESSADO", "PROPRIETARIO", "CLIENTE", "PRODUTOR", "RAZAO SOCIAL"]),
        "cliente_alt": find_col(headers, ["CLIENTE", "NOME"]),
        "cpf_cnpj": find_col(headers, ["CPF", "CNPJ", "CPF CNPJ"]),
        "consultor": find_col(headers, ["REMETENTE", "CONSULTOR", "TECNICO", "AGRONOMO"]),
        "telefone": find_col(headers, ["TELEFONE", "CELULAR", "WHATSAPP", "FONE"]),
        "email": find_col(headers, ["EMAIL", "E MAIL"]),
        "propriedade_nome": find_col(headers, ["PROPRIEDADE", "FAZENDA", "LOCAL"]),
        "municipio": find_col(headers, ["MUNICIPIO", "CIDADE"]),
        "uf": find_col(headers, ["ESTADO", "UF"]),
        "talhao": find_col(headers, ["TALHAO", "IDENTIFICACAO", "GLEBA", "PIVO", "AMOSTRA"]),
        "cultura": find_col(headers, ["CULTURA", "ESPECIE"]),
        "variedade": find_col(headers, ["VARIEDADE", "CULTIVAR", "HIBRIDO"]),
        "estadio": find_col(headers, ["ESTADIO TECIDO", "ESTADIO", "PROFUNDIDADE", "FENOLOGIA", "MATERIAL"]),
        "produtividade": find_col(headers, ["PRODUTIVIDADE"]),
        "data_entrada": find_col(headers, ["DT ENTRADA", "DATA ENTRADA", "ENTRADA"]),
        "data_coleta": find_col(headers, ["DT COLETA", "DATA COLETA", "COLETA"]),
        "tipo_laudo": find_col(headers, ["TIPO LAUDO", "TIPO ANALISE", "TIPO", "ANALISE", "ENSAIO"]),
        "servico": find_col(headers, ["SERVICO"]),
        "obs": find_col(headers, ["OBS CAMPO", "OBSERVACAO", "OBS CLIENTE", "OBS"]),
        "obs_lab": find_col(headers, ["OBS LABORATORIO", "OBS LAB"]),
        "obs_cli": find_col(headers, ["OBS CLIENTE"]),
        "status_portal": find_col(headers, ["STATUS"]),
        "situacao_portal": find_col(headers, ["SITUACAO"]),
    }

    if col["numero_lab"] == -1:
        raise ValueError(f"Coluna de Nº LABOR/Código não encontrada em '{file_path.name}'. Cabeçalhos: {headers}")

    records: List[Dict[str, Any]] = []
    for r in rows[header_idx + 1 :]:
        if not r:
            continue

        def get_str(idx: int) -> str:
            if idx == -1 or idx >= len(r) or r[idx] is None:
                return ""
            return str(r[idx]).strip()

        numero_lab = get_str(col["numero_lab"])
        if not numero_lab:
            continue

        primary_cli = get_str(col["cliente_nome"])
        alt_cli = get_str(col["cliente_alt"])
        cliente_nome = primary_cli or alt_cli or "CLIENTE NÃO INFORMADO"
        consultor = get_str(col["consultor"]) or (alt_cli if alt_cli and alt_cli.lower() != cliente_nome.lower() else "")
        numero_pedido = get_str(col["numero_pedido"]) or f"PED-{numero_lab}"
        raw_tipo = get_str(col["tipo_laudo"])
        raw_servico = get_str(col["servico"])
        tipo_laudo = map_tipo_laudo(raw_tipo, tipo_padrao, servico=raw_servico)

        obs_lab = get_str(col["obs_lab"])
        obs_cli = get_str(col["obs_cli"])
        obs_geral = get_str(col["obs"]) or obs_cli or obs_lab

        records.append(
            {
                "numero_lab": numero_lab,
                "numero_pedido": numero_pedido,
                "codigo_erp": get_str(col["codigo_erp"]) or None,
                "cliente_nome": cliente_nome,
                "cpf_cnpj": get_str(col["cpf_cnpj"]) or None,
                "consultor": consultor or None,
                "telefone": get_str(col["telefone"]) or None,
                "email": get_str(col["email"]) or None,
                "propriedade_nome": get_str(col["propriedade_nome"]) or None,
                "municipio": get_str(col["municipio"]) or None,
                "uf": get_str(col["uf"]).upper()[:2] or None,
                "talhao": get_str(col["talhao"]) or "AM. 1",
                "cultura": get_str(col["cultura"]).upper() or None,
                "variedade": get_str(col["variedade"]) or None,
                "estadio_ou_profundidade": get_str(col["estadio"]) or None,
                "data_entrada": to_iso_date(r[col["data_entrada"]] if col["data_entrada"] != -1 and col["data_entrada"] < len(r) else None),
                "data_coleta": to_iso_date(r[col["data_coleta"]] if col["data_coleta"] != -1 and col["data_coleta"] < len(r) else None),
                "tipo_laudo": tipo_laudo,
                "origem_dados": "bot_python_erp",
                "metadados_extras_json": {
                    "produtividade": get_str(col["produtividade"]) or None,
                    "obs_campo": obs_geral or None,
                    "obs_laboratorio": obs_lab or None,
                    "obs_cliente": obs_cli or None,
                    "tipo_portal": raw_tipo or None,
                    "servico_portal": raw_servico or None,
                    "status_portal": get_str(col["status_portal"]) or None,
                    "situacao_portal": get_str(col["situacao_portal"]) or None,
                    "arquivo_origem": file_path.name,
                },
            }
        )
    return records


class SupabaseRestSync:
    def __init__(self, url: str, service_role_key: str) -> None:
        self.base = url.rstrip("/") + "/rest/v1"
        self.session = requests.Session()
        self.session.headers.update(
            {
                "apikey": service_role_key,
                "Authorization": f"Bearer {service_role_key}",
                "Content-Type": "application/json",
                "Prefer": "return=representation",
            }
        )
        self._cache_clientes: Dict[str, str] = {}
        self._cache_propriedades: Dict[str, str] = {}
        self._cache_pedidos: Dict[str, str] = {}

    def _req(self, method: str, endpoint: str, params=None, json_body=None, extra_headers=None):
        headers = dict(extra_headers or {})
        resp = self.session.request(
            method,
            f"{self.base}/{endpoint}",
            params=params,
            json=json_body,
            headers=headers,
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(f"Supabase {method} {endpoint} falhou ({resp.status_code}): {resp.text}")
        return resp.json() if resp.text else []

    def upsert_record(self, rec: Dict[str, Any]) -> str:
        # 1. Cliente
        cli_key = f"erp:{rec['codigo_erp']}" if rec["codigo_erp"] else f"nome:{rec['cliente_nome'].lower()}"
        cliente_id = self._cache_clientes.get(cli_key)
        if not cliente_id:
            existing = []
            if rec["codigo_erp"]:
                existing = self._req("GET", "clientes", params={"select": "id", "codigo_erp": f"eq.{rec['codigo_erp']}"})
            if not existing:
                existing = self._req("GET", "clientes", params={"select": "id", "nome": f"ilike.{rec['cliente_nome']}", "limit": "1"})
            if existing:
                cliente_id = existing[0]["id"]
            else:
                created = self._req(
                    "POST",
                    "clientes",
                    json_body={
                        "codigo_erp": rec["codigo_erp"],
                        "nome": rec["cliente_nome"],
                        "cpf_cnpj": rec["cpf_cnpj"],
                        "consultor": rec["consultor"],
                        "telefone": rec["telefone"],
                        "email": rec["email"],
                    },
                )
                cliente_id = created[0]["id"]
            self._cache_clientes[cli_key] = cliente_id

        # 2. Propriedade
        propriedade_id = None
        if rec["propriedade_nome"] and rec["propriedade_nome"] != "***":
            prop_key = f"{cliente_id}::{rec['propriedade_nome'].lower()}"
            propriedade_id = self._cache_propriedades.get(prop_key)
            if not propriedade_id:
                existing = self._req(
                    "GET",
                    "propriedades",
                    params={
                        "select": "id",
                        "cliente_id": f"eq.{cliente_id}",
                        "nome": f"ilike.{rec['propriedade_nome']}",
                        "limit": "1",
                    },
                )
                if existing:
                    propriedade_id = existing[0]["id"]
                else:
                    created = self._req(
                        "POST",
                        "propriedades",
                        json_body={
                            "cliente_id": cliente_id,
                            "nome": rec["propriedade_nome"],
                            "municipio": rec["municipio"],
                            "uf": rec["uf"],
                        },
                    )
                    propriedade_id = created[0]["id"]
                self._cache_propriedades[prop_key] = propriedade_id

        # 3. Pedido
        ped_key = rec["numero_pedido"]
        pedido_id = self._cache_pedidos.get(ped_key)
        if not pedido_id:
            upserted_ped = self._req(
                "POST",
                "pedidos",
                params={"on_conflict": "numero_pedido"},
                extra_headers={"Prefer": "resolution=merge-duplicates,return=representation"},
                json_body={
                    "numero_pedido": ped_key,
                    "cliente_id": cliente_id,
                    "propriedade_id": propriedade_id,
                    "data_entrada": rec["data_entrada"],
                },
            )
            pedido_id = upserted_ped[0]["id"]
            self._cache_pedidos[ped_key] = pedido_id

        # 4. Amostra (atualiza sem sobrescrever status 'emitida')
        existing_sample = self._req("GET", "amostras", params={"select": "id,status", "numero_lab": f"eq.{rec['numero_lab']}"})
        payload = {
            "pedido_id": pedido_id,
            "numero_lab": rec["numero_lab"],
            "tipo_laudo": rec["tipo_laudo"],
            "talhao": rec["talhao"],
            "cultura": rec["cultura"],
            "variedade": rec["variedade"],
            "estadio_ou_profundidade": rec["estadio_ou_profundidade"],
            "data_coleta": rec["data_coleta"],
            "origem_dados": rec["origem_dados"],
            "metadados_extras_json": rec["metadados_extras_json"],
        }
        if existing_sample:
            self._req("PATCH", "amostras", params={"id": f"eq.{existing_sample[0]['id']}"}, json_body=payload)
            return "updated"
        payload["status"] = "recebida"
        self._req("POST", "amostras", json_body=payload)
        return "inserted"


def process_file(syncer: SupabaseRestSync, file_path: Path, tipo_padrao: str) -> None:
    print(f"[{dt.datetime.now().strftime('%H:%M:%S')}] Lendo '{file_path.name}'...")
    records = parse_erp_file(file_path, tipo_padrao)
    inserted = updated = errors = 0
    for rec in records:
        try:
            action = syncer.upsert_record(rec)
            if action == "inserted":
                inserted += 1
            else:
                updated += 1
        except Exception as exc:
            errors += 1
            print(f"  [ERRO] Lab #{rec['numero_lab']}: {exc}")
    print(f"  -> Concluído: {len(records)} linhas | +{inserted} novas | ~{updated} atualizadas | !{errors} erros")


def main() -> int:
    parser = argparse.ArgumentParser(description="Sincroniza planilhas do ERP com o Supabase.")
    parser.add_argument("arquivo", nargs="?", help="Caminho para uma planilha .xlsx ou .csv")
    parser.add_argument("--tipo", default=os.getenv("TIPO_LAUDO_PADRAO", "foliar_dris"), help="Tipo de laudo padrão")
    parser.add_argument("--watch", action="store_true", help="Monitora a pasta PASTA_EXPORTACAO_ERP continuamente")
    args = parser.parse_args()

    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        print("ERRO: Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo bot_integracao/.env", file=sys.stderr)
        return 1

    syncer = SupabaseRestSync(url, key)

    if args.arquivo:
        process_file(syncer, Path(args.arquivo), args.tipo)
        return 0

    if args.watch:
        pasta = Path(os.getenv("PASTA_EXPORTACAO_ERP", ""))
        if not pasta.exists():
            print(f"ERRO: Pasta '{pasta}' não existe. Ajuste PASTA_EXPORTACAO_ERP no .env.", file=sys.stderr)
            return 1
        processados = pasta / "processados"
        processados.mkdir(exist_ok=True)
        interval = int(os.getenv("INTERVALO_SEGUNDOS", "15"))
        print(f"Monitorando '{pasta}' a cada {interval}s (Ctrl+C para sair)...")
        while True:
            for f in sorted(pasta.iterdir()):
                if f.is_file() and f.suffix.lower() in (".xlsx", ".xlsm", ".csv") and not f.name.startswith("~$"):
                    try:
                        process_file(syncer, f, args.tipo)
                        stamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
                        shutil.move(str(f), str(processados / f"{f.stem}_{stamp}{f.suffix}"))
                    except Exception as exc:
                        print(f"[ERRO] Falha ao processar '{f.name}': {exc}")
            time.sleep(interval)

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
