#!/usr/bin/env python3
"""Codemod de endurecimento das Edge Functions (idempotente).

- troca Access-Control-Allow-Origin "*" por ALLOWED_ORIGIN (supabase/functions/_shared/cors.ts)
- envolve o handler em withAuth(<politica>, ...) (supabase/functions/_shared/guard.ts)

Uso: python3 scripts/harden-functions.py [--check]
"""
import re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent / "supabase" / "functions"
PUBLIC = {"whatsapp-webhook", "site-chat", "admin-setup", "chcall-chatwoot", "mercadolivre-webhook", "mercadolivre-process-events"}  # validam segredo/estado por conta própria
ADMIN = {"create-user", "update-user", "clone-goals", "sync-ai-models", "recalculate-import-costs", "whatsapp-configure-webhook"}
SERVE = re.compile(r'^((?:Deno\.)?serve)\(\s*(async\s*\(\s*req(?:\s*:\s*(?:Request|any))?\s*\)\s*=>\s*\{)', re.M)
CLOSE = re.compile(r'^\}\)\s*;?[ \t]*$', re.M)   # fechamento do serve na coluna 0
CORS_STAR = re.compile(r'(["\'])Access-Control-Allow-Origin\1\s*:\s*(["\'])\*\2')
IMPORTS = 'import { ALLOWED_ORIGIN } from "../_shared/cors.ts";\nimport { withAuth } from "../_shared/guard.ts";\n'

check = "--check" in sys.argv
problems, changed = [], 0
for index in sorted(ROOT.glob("*/index.ts")):
    name = index.parent.name
    if name.startswith("_"):
        continue
    src = index.read_text()
    policy = "public" if name in PUBLIC else "admin" if name in ADMIN else "user"
    if name in PUBLIC:
        if CORS_STAR.search(src): problems.append(f"{name}: ainda tem CORS '*'")
        continue  # endpoint público valida o seu próprio segredo/identidade
    if "withAuth(" in src:
        if CORS_STAR.search(src): problems.append(f"{name}: ainda tem CORS '*'")
        continue
    if check:
        problems.append(f"{name}: sem withAuth (rode scripts/harden-functions.py)"); continue

    out = CORS_STAR.sub('"Access-Control-Allow-Origin": ALLOWED_ORIGIN', src)
    m = SERVE.search(out)
    if not m:
        problems.append(f"{name}: padrão serve(async (req) => {{ não encontrado"); continue
    head, tail = out[:m.start()], out[m.end():]
    end = CLOSE.search(tail)
    if not end:
        problems.append(f"{name}: fechamento do serve não encontrado"); continue
    tail = tail[:end.start()] + '}));' + tail[end.end():]
    out = head + f'{m.group(1)}(withAuth("{policy}", {m.group(2)}' + tail
    index.write_text(IMPORTS + out)
    changed += 1
    print(f"ok  {name:30s} -> {policy}")

print(f"\n{changed} função(ões) alterada(s).")
if problems:
    print("\nATENÇÃO:\n  " + "\n  ".join(problems)); sys.exit(1)
