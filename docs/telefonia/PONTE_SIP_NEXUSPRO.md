# Ponte SIP própria do NexusPro (segunda instância, sem mexer no BeBrave)

Tudo abaixo é executado por você na VPS. Nenhum comando imprime segredos.
Não coloque chaves em chat, repositório ou ficheiros versionados.

## 1. Descobrir a imagem da ponte atual (só lê)
```
docker inspect sip-ponte --format '{{.Config.Image}}'
docker service inspect sip-ws --format '{{json .Spec.TaskTemplate.Networks}}'
```
Anote o nome da imagem (IMAGEM) e a rede do `sip-ws` (REDE, a do Traefik).

## 2. Gerar a chave da NOVA ponte e a chave de criptografia
Guarde cada valor num gestor de senhas; não os cole em chats.
```
openssl rand -hex 32      # NOVA_CHAVE_PONTE  (SIP_PONTE_CHAVE da ponte e SIP_BRIDGE_API_KEY do NexusPro)
openssl rand -base64 32   # TELEPHONY_ENCRYPTION_KEY
```

## 3. Subir a segunda ponte (portas diferentes das do BeBrave)
Substitua IMAGEM e cole a NOVA_CHAVE_PONTE só no terminal:
```
docker volume create sip-ponte-nexuspro-dados
docker run -d --name sip-ponte-nexuspro --restart unless-stopped --network host \
  -v sip-ponte-nexuspro-dados:/dados \
  -e SIP_PONTE_CHAVE='COLE_A_NOVA_CHAVE_PONTE' \
  -e MEU_IP=145.223.31.209 -e OUVIR=172.18.0.1 -e PORTA=8093 \
  -e SIP_PORTA=5064 -e CONTA_PORTA=5080 -e RTP_PORTA=10040 -e RTP_FIM=10079 \
  -e MAX_CHAMADAS=2 -e DADOS=/dados \
  IMAGEM
```
Firewall: abrir UDP 10040-10079 (RTP) e as portas SIP necessárias para o operador, como já foi feito para a ponte do BeBrave.
Se a imagem do BeBrave correr como `nobody`, o volume precisa de permissão de escrita (`docker run --rm -v sip-ponte-nexuspro-dados:/d alpine chown 65534:65534 /d`).

## 4. Rota pública HTTPS/WSS para o navegador
Ficheiro `/opt/sip-ponte-nexuspro/default.conf`:
```
server {
  listen 8080;
  location /sip-ponte/ {
    proxy_pass http://172.18.0.1:8093/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
  }
}
```
Serviço (troque REDE pela rede anotada no passo 1):
```
docker service create --name sip-ponte-nexuspro-proxy --network REDE --limit-memory 64m \
  --mount type=bind,source=/opt/sip-ponte-nexuspro/default.conf,target=/etc/nginx/conf.d/default.conf,readonly \
  --label traefik.enable=true \
  --label 'traefik.http.routers.sipponte-nx.rule=Host(`sbnexuspro.nextsolutions.pt`) && PathPrefix(`/sip-ponte/`)' \
  --label traefik.http.routers.sipponte-nx.entrypoints=websecure \
  --label traefik.http.routers.sipponte-nx.priority=100 \
  --label traefik.http.routers.sipponte-nx.tls.certresolver=letsencryptresolver \
  --label traefik.http.services.sipponte-nx.loadbalancer.server.port=8080 \
  nginx:1.27-alpine
```
Teste (deve responder 401, e não 404/502): `curl -i https://sbnexuspro.nextsolutions.pt/sip-ponte/contas`

## 5. Segredos da função telephony-control (stack spnexuspro, serviço functions)
- `SIP_BRIDGE_URL` = `https://sbnexuspro.nextsolutions.pt/sip-ponte`
- `SIP_BRIDGE_API_KEY` = NOVA_CHAVE_PONTE
- `SIP_BRIDGE_WEBHOOK_URL` = `https://sbnexuspro.nextsolutions.pt/functions/v1/telephony-control`
- `TELEPHONY_ENCRYPTION_KEY` = valor gerado no passo 2
Depois reinicie só o serviço `functions` do spnexuspro.

## 6. Ativar o fornecedor Linha Virtual (SQL, só depois do teste do passo 4)
Ver `docs/telefonia/ATIVAR_LINHA_VIRTUAL.sql`.

## 7. Testar
Administração > Configurar Telefonia SIP: escolher o utilizador, preencher a linha e Guardar.
Depois: Vendas > Chamadas, escolher a linha e ligar para um número de teste.
