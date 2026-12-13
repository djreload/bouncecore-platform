#!/bin/sh

set -u

LIVE_SOURCE_URL="${TRANSCODER_SOURCE_URL:-http://stream-core:8088/api/transcoder/source}"
AUTO_DJ_NEXT_URL="${AUTO_DJ_NEXT_URL:-http://app:3000/internal/stream/auto-dj/next}"
AUTO_DJ_RECORDING_URL="${AUTO_DJ_RECORDING_URL:-http://app:3000/internal/stream/auto-dj/recording}"
LIVE_TOKEN="${STREAM_CORE_INTERNAL_TOKEN:-}"
TASK_TOKEN="${INTERNAL_TASK_TOKEN:-}"
HLS_ROOT="/hls/live"
RECORDING_ROOT="/media/auto-dj/live"

ON_AIR="/media/auto-dj/.on-air"

live_source() {
  wget -q -T 5 -O - --header "Authorization: Bearer $LIVE_TOKEN" "$LIVE_SOURCE_URL" 2>/dev/null
}

auto_dj() {
  wget -q -T 5 -O - --header "Authorization: Bearer $TASK_TOKEN" "$@" 2>/dev/null
}

# Run in a subshell with exec so $! is the actual encoder when a DJ returns.
run_program() {
  mkdir -p "$HLS_ROOT/240p" "$HLS_ROOT/480p" "$HLS_ROOT/720p"
  rm -f "$HLS_ROOT/master.m3u8" "$HLS_ROOT"/*p/index.m3u8 "$HLS_ROOT"/*p/segment_*.ts

  exec ffmpeg -nostdin -hide_banner -loglevel error \
    -fflags +genpts+discardcorrupt -thread_queue_size 1024 "$@" \
    -filter_complex "[0:v]split=3[v240][v480][v720];[v240]scale=w=426:h=240:force_original_aspect_ratio=decrease,pad=426:240:(ow-iw)/2:(oh-ih)/2[v240out];[v480]scale=w=854:h=480:force_original_aspect_ratio=decrease,pad=854:480:(ow-iw)/2:(oh-ih)/2[v480out];[v720]scale=w=1280:h=720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2[v720out]" \
    -map "[v240out]" -map 0:a:0 \
    -map "[v480out]" -map 0:a:0 \
    -map "[v720out]" -map 0:a:0 \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 60 -sc_threshold 0 \
    -c:a aac -ar 48000 \
    -b:v:0 500k -maxrate:v:0 535k -bufsize:v:0 1000k -b:a:0 96k \
    -b:v:1 1200k -maxrate:v:1 1284k -bufsize:v:1 2400k -b:a:1 128k \
    -b:v:2 3000k -maxrate:v:2 3210k -bufsize:v:2 6000k -b:a:2 160k \
    -f hls -hls_time 2 -hls_list_size 8 -hls_delete_threshold 6 -hls_allow_cache 0 \
    -hls_flags delete_segments+independent_segments+omit_endlist+program_date_time+discont_start \
    -hls_start_number_source epoch -hls_segment_type mpegts -master_pl_name master.m3u8 \
    -var_stream_map "v:0,a:0,name:240p v:1,a:1,name:480p v:2,a:2,name:720p" \
    -hls_segment_filename "$HLS_ROOT/%v/segment_%010d.ts" \
    "$HLS_ROOT/%v/index.m3u8"
}

register_recording() {
  file_url="$1"
  started_at="$2"
  attempt=1

  while [ "$attempt" -le 3 ]; do
    response="$(wget -q -T 20 -O - --post-data="register=1" --header "Authorization: Bearer $TASK_TOKEN" "$AUTO_DJ_RECORDING_URL?fileUrl=$file_url&startedAt=$started_at" 2>/dev/null || true)"

    if [ "$response" = "registered" ] || [ "$response" = "discarded" ]; then
      return 0
    fi

    attempt=$((attempt + 1))
    sleep 2
  done

  return 1
}

finish_recording() {
  wait "$recorder" 2>/dev/null || true
  # A disconnect can make FFmpeg exit non-zero even after a complete set.
  if ffprobe -v error -show_entries stream=codec_type -of csv=p=0 "$recording_tmp" 2>/dev/null |
      awk '/^video/ {v=1} /^audio/ {a=1} END {exit !(v && a)}' &&
      ffprobe -v error -show_entries format=duration -of csv=p=0 "$recording_tmp" 2>/dev/null |
      awk '($1+0)>0 {valid=1} END {exit !valid}'; then
    if mv "$recording_tmp" "$RECORDING_ROOT/$recording_name"; then
      register_recording "/uploads/auto-dj/live/$recording_name" "$recording_started" ||
        echo "Auto DJ recording registration failed: $recording_name" >&2
    fi
  else
    rm -f "$recording_tmp"
    echo "Auto DJ could not save a playable recording." >&2
  fi
}

# The app must be able to add uploads and remove expired recordings. The HLS
# volume belongs to the encoder, while /media belongs to the web container.
mkdir -p "$RECORDING_ROOT"
chown "$(stat -c '%u:%g' /media)" /media/auto-dj "$RECORDING_ROOT"
rm -f "$ON_AIR"

while true; do
  if ! source_url="$(live_source)"; then
    sleep 2
    continue
  fi

  if [ -n "$source_url" ]; then
    run_program -i "$source_url" &
    program_pid=$!
    recorder=""
    if [ "$(auto_dj "$AUTO_DJ_RECORDING_URL")" = "1" ]; then
      recording_started="$(date -u +%s)"
      recording_name="live-$recording_started-$(cat /proc/sys/kernel/random/uuid).mp4"
      recording_tmp="$RECORDING_ROOT/.${recording_name}.part.mp4"
      # A recording failure must never terminate the public live encoder.
      ffmpeg -nostdin -hide_banner -loglevel error -fflags +genpts+discardcorrupt -i "$source_url" \
        -map 0:v:0 -map 0:a:0 -c copy -movflags +frag_keyframe+empty_moov+default_base_moof \
        "$recording_tmp" &
      recorder=$!
    fi
    wait "$program_pid" 2>/dev/null || true
    if [ -n "$recorder" ]; then
      kill -INT "$recorder" 2>/dev/null || true
      finish_recording
    fi
    sleep 1
    continue
  fi

  source_url="$(auto_dj --post-data="advance=1" "$AUTO_DJ_NEXT_URL")"
  if [ -z "$source_url" ] || [ ! -f "$source_url" ]; then
    sleep 2
    continue
  fi

  run_program -re -protocol_whitelist file -f mov -i "$source_url" &
  program_pid=$!
  while kill -0 "$program_pid" 2>/dev/null; do
    sleep 2
    if ! live="$(live_source)" || [ -n "$live" ] ||
        [ "$(auto_dj "$AUTO_DJ_NEXT_URL")" != "$source_url" ]; then
      kill -TERM "$program_pid" 2>/dev/null || true
      break
    fi
    if [ -s "$HLS_ROOT/master.m3u8" ] && kill -0 "$program_pid" 2>/dev/null; then
      printf '%s\n' "$source_url" > "$ON_AIR"
    fi
  done
  wait "$program_pid" 2>/dev/null || true
  rm -f "$ON_AIR"
done
