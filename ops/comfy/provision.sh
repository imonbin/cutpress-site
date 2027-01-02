#!/usr/bin/env bash
# CUTPRESS の「理想の ComfyUI」セットアップ（Vast.ai の ComfyUI テンプレート用）
#
# Vast のターミナルで：
#   curl -fsSL https://raw.githubusercontent.com/imonbin/cutpress-site/main/ops/comfy/provision.sh | bash
#
# 何度実行しても大丈夫（入っているものは飛ばす）。やること：
#   1. スタジオ用の部品（cutpress_tools：サイトからモデル・LoRA を入れる機能）を入れる
#   2. よく使うノード（GGUF・VideoHelperSuite・KJNodes・10S ノード）を入れる
#   3. FLUX.2 Klein（画像・速い）のモデルが無ければ入れる
#   4. ComfyUI を再起動する
#   5. トンネル（comfy.cutpress.net）が止まっていれば動かす（トークンがあるときだけ）
#   6. 見張り番を動かす（サイトからの確認が3時間とだえたら、サーバーが自分で止まる）
#
# トークン類は /workspace/.cutpress_env に「名前=値」で置く（このスクリプトが聞く）。
#   HF_TOKEN / CIVITAI_TOKEN / CF_TUNNEL_TOKEN
# Vast の「Account → Environment Variables」に入れておけば、借り直しても聞かれない。
set -uo pipefail

CUI="${COMFYUI_DIR:-/workspace/ComfyUI}"
ENVF=/workspace/.cutpress_env
RAW=https://raw.githubusercontent.com/imonbin/cutpress-site/main/ops/comfy
PY="$(command -v python3)"
[ -x /venv/main/bin/python ] && PY=/venv/main/bin/python

say(){ printf '\n\033[1m== %s\033[0m\n' "$*"; }
# 借りた直後（自動セットアップ）は ComfyUI の準備を少し待つ
for i in $(seq 1 60); do [ -d "$CUI" ] && break; sleep 10; done
[ -d "$CUI" ] || { echo "ComfyUI が $CUI にありません（COMFYUI_DIR=... で場所を指定）"; exit 1; }

# ---- トークン ----
touch "$ENVF"; chmod 600 "$ENVF"
getv(){ grep -E "^$1=" "$ENVF" 2>/dev/null | tail -1 | cut -d= -f2-; }
setv(){ grep -vE "^$1=" "$ENVF" > "$ENVF.tmp" 2>/dev/null; echo "$1=$2" >> "$ENVF.tmp"; mv "$ENVF.tmp" "$ENVF"; chmod 600 "$ENVF"; }
for k in HF_TOKEN CIVITAI_TOKEN CF_TUNNEL_TOKEN; do
  v="${!k:-}"; [ -z "$v" ] && v="$(getv $k)"
  # 人がターミナルで実行したときだけ聞く（自動セットアップ中に止まって待ち続けないように）
  if [ -z "$v" ] && [ -t 1 ] && [ -r /dev/tty ]; then
    read -r -s -t 120 -p "$k（無ければ Enter で飛ばす。画面には出ません）: " v < /dev/tty || v=""; echo
  fi
  [ -n "$v" ] && setv "$k" "$v"
done
set -a; . "$ENVF"; set +a

# ---- 1. スタジオ用の部品 ----
say "スタジオ用の部品（cutpress_tools）"
mkdir -p "$CUI/custom_nodes/cutpress_tools"
TOOLS="$CUI/custom_nodes/cutpress_tools"
# 3つそろったときだけ入れ替える（途中で失敗して、半分だけ新しくなるのを防ぐ）
TMPT="$(mktemp -d)"
if curl -fsSL "$RAW/cutpress_tools/{__init__,updater,watchdog}.py" -o "$TMPT/#1.py"; then
  cp "$TMPT"/*.py "$TOOLS/" && echo "OK"
else echo "部品を取れませんでした（前のものをそのまま使います）"; fi
rm -rf "$TMPT"

# ---- 2. ノード ----
say "ノード"
node(){ local name="$1" url="$2"; local d="$CUI/custom_nodes/$name"
  if [ -d "$d/.git" ]; then git -C "$d" pull -q --ff-only || true; echo "更新: $name"
  else git clone -q --depth 1 "$url" "$d" && echo "追加: $name"; fi
  [ -f "$d/requirements.txt" ] && "$PY" -m pip install -q -r "$d/requirements.txt" || true; }
node ComfyUI-GGUF https://github.com/city96/ComfyUI-GGUF
node ComfyUI-VideoHelperSuite https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite
node ComfyUI-KJNodes https://github.com/kijai/ComfyUI-KJNodes
node 10S-Comfy-nodes https://github.com/TenStrip/10S-Comfy-nodes
node ComfyUI-Frame-Interpolation https://github.com/Fannovel16/ComfyUI-Frame-Interpolation
"$PY" -m pip install -q -U "huggingface_hub[hf_xet]" || true

# ---- 3. 基本モデル（FLUX.2 Klein 4B） ----
say "基本モデル（FLUX.2 Klein）"
M="$CUI/models"; mkdir -p "$M/diffusion_models" "$M/text_encoders" "$M/vae" "$M/loras" "$M/checkpoints"
get(){ local url="$1" dest="$2"; [ -s "$dest" ] && { echo "あり: $(basename "$dest")"; return; }
  local h=(); [ -n "${HF_TOKEN:-}" ] && h=(-H "Authorization: Bearer $HF_TOKEN")
  curl -fL --retry 3 "${h[@]}" -o "$dest.part" "$url" && mv "$dest.part" "$dest" && echo "入れた: $(basename "$dest")"; }
get https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8/resolve/main/flux-2-klein-4b-fp8.safetensors "$M/diffusion_models/flux-2-klein-4b-fp8.safetensors"
get https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b_fp8_mixed.safetensors "$M/text_encoders/qwen_3_4b_fp8_mixed.safetensors"
get https://huggingface.co/Comfy-Org/Flux-2-Klein-4B/resolve/main/split_files/vae/flux2-vae.safetensors "$M/vae/flux2-vae.safetensors"
# 仕上げ用（画像アップスケール）。コマ補間の RIFE は初回に自動で入る
mkdir -p "$M/upscale_models"
get https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth "$M/upscale_models/RealESRGAN_x4plus.pth"
# それ以外（LTX-2.5・SDXL・LoRA・10Eros など）は、サイトの「モデル」タブから URL で入れる

# ---- 3.5 ComfyUI の起動設定 ----
# テンプレートの設定（/etc/portal.yaml）に ComfyUI が無いと、Vast の仕組みでは ComfyUI が起動しない。
# そのときは自前で起動する（ポート 18188 ＝ トンネルの行き先）
if [ -d /etc/supervisor/conf.d ] && ! grep -qi comfyui /etc/portal.yaml 2>/dev/null; then
  say "ComfyUI を自前で起動する設定"
  cat > /etc/supervisor/conf.d/cutpress-comfyui.conf <<CONF
[program:cutpress-comfyui]
directory=$CUI
command=$PY main.py --listen 127.0.0.1 --port 18188
autostart=true
autorestart=true
startsecs=10
stdout_logfile=/workspace/comfyui.log
redirect_stderr=true
CONF
  (supervisorctl reread && supervisorctl update) >/dev/null 2>&1 && echo "ComfyUI を起動しました（ログ: /workspace/comfyui.log）"
fi

# ---- 4. ComfyUI を再起動 ----
say "ComfyUI を再起動"
svc=""
command -v supervisorctl >/dev/null && svc="$( (supervisorctl status 2>/dev/null || true) | awk 'tolower($1) ~ /comfy/ && $2 != "STARTING" {print $1; exit}')"
if [ -n "$svc" ]; then
  supervisorctl restart "$svc" >/dev/null 2>&1 && echo "再起動しました（$svc）。1〜2分で使えます" || echo "ComfyUI は起動の途中です（このあと自動で立ち上がります）"
else
  echo "自動で再起動できませんでした。Vast の画面でインスタンスを再起動してください"
fi

# ---- 5. トンネル ----
say "トンネル（comfy.cutpress.net）"
CF="$(command -v cloudflared || echo /opt/instance-tools/bin/cloudflared)"
if [ -n "${CF_TUNNEL_TOKEN:-}" ] && command -v supervisorctl >/dev/null && [ -d /etc/supervisor/conf.d ]; then
  # サーバーを止めて・また起動しても、トンネルが自動で立ち上がるようにする
  cat > /etc/supervisor/conf.d/cutpress-tunnel.conf <<CONF
[program:cutpress-tunnel]
command=/bin/sh -c '. /workspace/.cutpress_env; exec $CF tunnel --no-autoupdate run --token "\$CF_TUNNEL_TOKEN"'
autostart=true
autorestart=true
startretries=999
stdout_logfile=/workspace/cloudflared.log
redirect_stderr=true
CONF
  pkill -f "cloudflared.*tunnel.*run" 2>/dev/null; sleep 1
  supervisorctl reread >/dev/null; supervisorctl update >/dev/null; supervisorctl restart cutpress-tunnel >/dev/null 2>&1 || supervisorctl start cutpress-tunnel
  sleep 4; supervisorctl status cutpress-tunnel
  echo "トンネルを自動起動にしました（ログ: /workspace/cloudflared.log）"
elif pgrep -f "cloudflared.*tunnel" >/dev/null; then echo "動いています"
elif [ -n "${CF_TUNNEL_TOKEN:-}" ]; then
  nohup "$CF" tunnel --no-autoupdate run --token "$CF_TUNNEL_TOKEN" > /workspace/cloudflared.log 2>&1 &
  echo "動かしました（ログ: /workspace/cloudflared.log）。サーバーを起動し直したときは、このスクリプトをもう一度実行してください"
else echo "CF_TUNNEL_TOKEN が無いので飛ばしました（comfy.cutpress.net につながりません）"; fi

# ---- 6. 見張り番 ----
# サイトからの確認が3時間とだえたら、サーバーが自分で自分を止める（料金の止め忘れ防止）
say "見張り番（サイトが見えなくなったら自分で停止）"
if [ -d /etc/supervisor/conf.d ] && [ -f "$TOOLS/watchdog.py" ]; then
  cat > /etc/supervisor/conf.d/cutpress-watchdog.conf <<CONF
[program:cutpress-watchdog]
command=$PY $TOOLS/watchdog.py
autostart=true
autorestart=true
startretries=999
stdout_logfile=/workspace/cutpress_watchdog.log
redirect_stderr=true
CONF
  supervisorctl reread >/dev/null; supervisorctl update >/dev/null; supervisorctl restart cutpress-watchdog >/dev/null 2>&1
  sleep 2; tail -1 /workspace/cutpress_watchdog.log 2>/dev/null
else echo "このサーバーでは使えません"; fi

say "完了。サイトの「モデル」タブで中身を確認できます"
df -h /workspace | tail -1
