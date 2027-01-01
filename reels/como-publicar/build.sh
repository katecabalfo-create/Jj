#!/bin/sh
# Rehace el video. Requiere la biblioteca Lemo-Opuscar instalada (con `deps voice`) y ffmpeg 7 o superior.
#   LEMO=~/.lemo-opuscar sh reels/como-publicar/build.sh
set -e
P=$(cd "$(dirname "$0")" && pwd); LEMO=${LEMO:-$HOME/.lemo-opuscar}; W="$P/.work"; mkdir -p "$W"; cd "$LEMO"
[ -f "$P/voz/i.wav" ] || .venv/bin/python core/tts/tts.py "$P/lines.json" "$P/voz"
node core/render/video.mjs "$P" --out "$W/raw.mp4" --size 1080x1920 --fps 30 --workers 4 &
V=$!
node core/render/events.mjs "$P" --out "$W/events.json"
.venv/bin/python "$P/audio.py" "$LEMO" "$P" "$W/events.json" "$W/mix.wav"
wait $V
sh core/render/mux.sh "$W/raw.mp4" "$W/mix.wav" "$P/como-publicar.mp4" 30 0
node "$P/srt.mjs"
ffmpeg -v error -y -ss 27.2 -i "$P/como-publicar.mp4" -frames:v 1 -q:v 3 "$P/poster.jpg"
