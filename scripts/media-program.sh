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
  wget -q -T 5 -O - --header "Authorization: Bearer $LIVE_TOKEN" --header "X-Auto-DJ-Source: 1" "$LIVE_SOURCE_URL" 2>/dev/null
}

auto_dj() {
  wget -q -T 5 -O - --header "Authorization: Bearer $TASK_TOKEN" "$@" 2>/dev/null
}

# Draw the badge on the programme, never on the recording. Normalise both
# inputs before mixing so a change of frame size, frame rate or audio layout
# cannot interrupt the handoff.
canvas="scale=w=1280:h=720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p"
badge="drawtext=fontfile=/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf:text=REPLAY:fontsize=24:fontcolor=0xBDFB45:box=1:boxcolor=0x070914@0.85:boxborderw=10:x=w-tw-34:y=32"
audio="aresample=48000,aformat=channel_layouts=stereo"
fade=1.2
playlist="$HLS_ROOT/720p/index.m3u8"

reset_program() {
  rm -f "$HLS_ROOT/master.m3u8" "$HLS_ROOT"/*p/index.m3u8 "$HLS_ROOT"/*p/segment_*.ts "$HLS_ROOT"/*p/segment_*.ts.tmp
}

next_segment() {
  awk -F: '/^#EXT-X-MEDIA-SEQUENCE:/ {n=$2} /^#EXTINF:/ {n++} END {printf "%.0f", n}' "$playlist"
}

# Replays have two-second GOPs, except for the last segment flushed on
# interruption. Resume from the end of the video already sent to viewers.
replay_position() {
  awk -F: -v first="$first_segment" '
    /^#EXT-X-MEDIA-SEQUENCE:/ {n=$2}
    /^#EXTINF:/ {duration=$2+0; n++}
    END {if (n>first) printf "%.6f", (n-first-1)*2+duration}
  ' "$playlist"
}

# Run in a subshell with exec so $! is the actual encoder when a DJ returns.
run_program() {
  mode="$1"
  input="$2"
  if [ "$mode" = replay ]; then
    set -- -re -protocol_whitelist file -f mov -i "$input"
    graph="[0:v]fps=30,$canvas,$badge[video];[0:a:0]$audio[sound]"
  else
    set -- -thread_queue_size 1024 -i "$input"
    graph="[0:v]$canvas[video];[0:a:0]$audio[sound]"
    if [ "$mode" = handoff ]; then
      set -- -analyzeduration 500000 "$@" -ss "$position" -t "$fade" -protocol_whitelist file -f mov -i "$replay" -tune zerolatency
      graph="[0:v]setpts=PTS-STARTPTS,$canvas[studio];
        [1:v]setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop_duration=$fade,trim=duration=$fade,$canvas,$badge,format=yuva420p,fade=t=out:d=$fade:alpha=1[tail];
        [studio][tail]overlay=eof_action=pass:repeatlast=0[video];
        [0:a:0]asetpts=PTS-STARTPTS,$audio,afade=t=in:d=$fade[studio_audio];
        [1:a:0]asetpts=PTS-STARTPTS,$audio,afade=t=out:d=$fade[tail_audio];
        [studio_audio][tail_audio]amix=inputs=2:duration=first:normalize=0[sound]"
    elif [ "$mode" = fade_in ]; then
      graph="[0:v]$canvas,fade=t=in:d=$fade[video];[0:a:0]$audio,afade=t=in:d=$fade[sound]"
    fi
  fi

  # Keep old segments available to buffered viewers. append_list places an
  # HLS discontinuity before the new encoder's timestamps and resumes numbering.
  append=""
  if [ -s "$playlist" ]; then
    append="+append_list"
    # FFmpeg loses track of expired files outside the playlist on each restart.
    find "$HLS_ROOT" -type f -name 'segment_*.ts*' -mmin +2 -delete
  elif [ "$mode" = replay ]; then
    set -- "$@" -start_number "$first_segment"
  else
    set -- "$@" -hls_start_number_source epoch
  fi
  exec ffmpeg -nostdin -hide_banner -loglevel error \
    -fflags +genpts+discardcorrupt "$@" \
    -filter_complex "$graph;[video]split=3[v240][v480][v720out];[v240]scale=426:240[v240out];[v480]scale=854:480[v480out];[sound]asplit=3[a240][a480][a720]" \
    -map "[v240out]" -map "[a240]" \
    -map "[v480out]" -map "[a480]" \
    -map "[v720out]" -map "[a720]" \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 60 -sc_threshold 0 -force_key_frames "expr:gte(t,n_forced*2)" \
    -c:a aac -ar 48000 \
    -b:v:0 500k -maxrate:v:0 535k -bufsize:v:0 1000k -b:a:0 96k \
    -b:v:1 1200k -maxrate:v:1 1284k -bufsize:v:1 2400k -b:a:1 128k \
    -b:v:2 3000k -maxrate:v:2 3210k -bufsize:v:2 6000k -b:a:2 160k \
    -f hls -hls_time 2 -hls_list_size 8 -hls_delete_threshold 6 -hls_allow_cache 0 \
    -hls_flags "delete_segments+independent_segments+omit_endlist+program_date_time+temp_file$append" \
    -hls_segment_type mpegts -master_pl_name master.m3u8 \
    -var_stream_map "v:0,a:0,name:240p v:1,a:1,name:480p v:2,a:2,name:720p" \
    -hls_segment_filename "$HLS_ROOT/%v/segment_%010d.ts" \
    "$HLS_ROOT/%v/index.m3u8"
}

recording_stem() {
  # An older stream core only returns a URL. Keep live playback working
  # without starting a recorder when we cannot identify the account.
  [ "${#recording_fingerprint}" -eq 16 ] || return 1
  case "$recording_fingerprint" in *[!a-f0-9]*) return 1 ;; esac
  case "$recording_started" in ""|*[!0-9]*) return 1 ;; esac
  stem="$(auto_dj --header "X-Stream-Key-Fingerprint: $recording_fingerprint" "$AUTO_DJ_RECORDING_URL?startedAt=$recording_started")" || return 1
  case "$stem" in
    *[!a-zA-Z0-9_-]*) return 1 ;;
    live-?*) printf '%s\n' "$stem" ;;
    *) return 1 ;;
  esac
}

register_recording() {
  file_url="$1"
  started_at="$2"
  attempt=1

  while [ "$attempt" -le 3 ]; do
    response="$(wget -q -T 20 -O - --post-data="register=1" --header "Authorization: Bearer $TASK_TOKEN" \
      --header "X-Stream-Key-Fingerprint: $recording_fingerprint" "$AUTO_DJ_RECORDING_URL?fileUrl=$file_url&startedAt=$started_at" 2>/dev/null || true)"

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
mkdir -p "$HLS_ROOT/240p" "$HLS_ROOT/480p" "$HLS_ROOT/720p"
reset_program
replay=""

while true; do
  if ! source_info="$(live_source)"; then
    sleep 2
    continue
  fi
  source_url="$(printf '%s\n' "$source_info" | sed -n '1p')"

  if [ -n "$source_url" ]; then
    rm -f "$ON_AIR"
    mode=live
    if [ -n "$replay" ]; then
      mode=fade_in
      if [ -r "$replay" ] && [ -s "$playlist" ]; then
        position="$(replay_position)"
        if [ -n "$position" ]; then
          mode=handoff
        fi
      fi
    fi
    run_program "$mode" "$source_url" &
    program_pid=$!
    replay=""
    recorder=""
    recording_fingerprint="$(printf '%s\n' "$source_info" | sed -n '2p')"
    recording_started="$(printf '%s\n' "$source_info" | sed -n '3p')"
    if stem="$(recording_stem)"; then
      recording_name="$stem-$(cat /proc/sys/kernel/random/uuid).mp4"
      recording_tmp="$RECORDING_ROOT/.${recording_name}.part.mp4"
      # A recording failure must never terminate the public live encoder.
      ffmpeg -nostdin -hide_banner -loglevel error -fflags +genpts+discardcorrupt -i "$source_url" \
        -map 0:v:0 -map 0:a:0 -c copy -movflags +frag_keyframe+empty_moov+default_base_moof \
        "$recording_tmp" &
      recorder=$!
      # A withdrawn recording permission must not interrupt the live encoder.
      while kill -0 "$recorder" 2>/dev/null && kill -0 "$program_pid" 2>/dev/null; do
        sleep 2
        if ! recording_stem >/dev/null; then
          kill -KILL "$recorder" 2>/dev/null || true
          wait "$recorder" 2>/dev/null || true
          rm -f "$recording_tmp"
          recorder=""
          break
        fi
      done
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
    rm -f "$ON_AIR"
    if [ -s "$playlist" ]; then
      reset_program
    fi
    sleep 2
    continue
  fi

  replay=""
  first_segment="$(date +%s)"
  if [ -s "$playlist" ]; then
    first_segment="$(next_segment)"
    # Keep the player attached while the next replay is being encoded.
    # Don't renew a stale heartbeat if the next file fails to start.
    if [ -s "$ON_AIR" ]; then
      printf '%s\n' "$source_url" > "$ON_AIR.next"
      touch -r "$ON_AIR" "$ON_AIR.next"
      mv "$ON_AIR.next" "$ON_AIR"
    fi
  fi
  run_program replay "$source_url" &
  program_pid=$!
  while kill -0 "$program_pid" 2>/dev/null; do
    sleep 2
    if ! live="$(live_source)" || [ -n "$live" ] ||
        [ "$(auto_dj "$AUTO_DJ_NEXT_URL")" != "$source_url" ]; then
      if [ -n "$live" ]; then
        replay="$source_url"
      fi
      kill -TERM "$program_pid" 2>/dev/null || true
      # A rate-limited file input can keep draining after TERM. Only the
      # replay process is disposable. temp_file protects published segments.
      sleep 0.3
      kill -KILL "$program_pid" 2>/dev/null || true
      break
    fi
    if [ -s "$HLS_ROOT/master.m3u8" ] && [ -s "$playlist" ] &&
        [ "$(next_segment)" -gt "$first_segment" ] && kill -0 "$program_pid" 2>/dev/null; then
      printf '%s\n' "$source_url" > "$ON_AIR"
    fi
  done
  wait "$program_pid" 2>/dev/null || true
done
