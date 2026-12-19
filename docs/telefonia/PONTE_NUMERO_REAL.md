# Mostrar o número real de quem liga (e não o ramal, ex.: 1002)

A ponte envia ao NexusPro o campo `de` = utilizador do cabeçalho SIP `From`. Muitos operadores/PBX colocam ali o
ramal interno (1002) e mandam o número real do cliente em `P-Asserted-Identity`, `Remote-Party-ID` ou no nome de exibição do `From`.

O NexusPro já aceita o campo novo `numero` (usa `numero` se vier, senão `de`). Falta a ponte enviá-lo.
Em `servicos/sip-ponte/app.py` (ponte do NexusPro), antes de `class Chamada`, acrescente:

```python
def numero_real(convite) -> str:
    for h in ("p-asserted-identity", "remote-party-id", "p-preferred-identity"):
        v = convite.um(h) or ""
        m = re.search(r"sip:\+?(\d{6,})@", v) or re.search(r"\+?(\d{8,})", v)
        if m: return m.group(1)
    m = re.search(r'"?\+?(\d{8,})"?\s*<', convite.um("from") or "")
    return m.group(1) if m else ""
```

e na linha do webhook de entrada (`h.post(self.webhook, json={"tipo": "entrada", ...`) acrescente a chave:

```python
"numero": numero_real(c.convite),
```

Depois reconstrua/reinicie só a ponte `sip-ponte-nexuspro`. Se, mesmo assim, vier vazio, o operador não envia o número real
nesses cabeçalhos: peça-lhes para activar "identificação de chamador (CLI/PAI)" na linha.
