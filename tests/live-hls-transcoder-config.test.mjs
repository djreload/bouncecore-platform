import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const composeFiles = ["docker-compose.instance.yml", "docker-compose.staging.yml"];
const mediaProgram = readFileSync(join(process.cwd(), "scripts", "media-program.sh"), "utf8");

test("Auto DJ labels the replay and blends picture and sound into the live HLS feed", () => {
  assert.match(mediaProgram, /drawtext=.*text=REPLAY/);
  assert.match(mediaProgram, /\$badge\[video\]/);
  assert.match(mediaProgram, /fade=t=out:d=\$fade:alpha=1/);
  assert.match(mediaProgram, /overlay=eof_action=pass:repeatlast=0/);
  assert.match(mediaProgram, /afade=t=in:d=\$fade/);
  assert.match(mediaProgram, /afade=t=out:d=\$fade/);
  assert.match(mediaProgram, /amix=inputs=2:duration=first:normalize=0/);
  assert.match(mediaProgram, /\+append_list/);
  assert.match(mediaProgram, /-map 0:v:0 -map 0:a:0 -c copy/, "record only the original live input");
});

for (const composeFile of composeFiles) {
  test(`${composeFile} writes rolling live HLS playlists`, () => {
    const content = `${readFileSync(join(process.cwd(), composeFile), "utf8")}\n${mediaProgram}`;

    assert.match(content, /-hls_flags [^\n]*omit_endlist/, "live playlists must not emit EXT-X-ENDLIST while OBS is connected");
    assert.match(content, /-hls_segment_type mpegts/, "MPEG-TS segments are more tolerant for long-running live playback");
    assert.match(content, /-hls_start_number_source epoch/, "epoch sequence numbers avoid browser cache collisions after reconnects");
    assert.doesNotMatch(content, /-hls_segment_type fmp4/, "fMP4 live segments previously caused finite-playback failures");
  });

  test(`${composeFile} connects the Auto DJ programme worker to shared media storage`, () => {
    const content = readFileSync(join(process.cwd(), composeFile), "utf8");

    assert.match(content, /AUTO_DJ_NEXT_URL: http:\/\/app:3000\/internal\/stream\/auto-dj\/next/);
    assert.match(content, /AUTO_DJ_RECORDING_URL: http:\/\/app:3000\/internal\/stream\/auto-dj\/recording/);
    assert.match(content, /media-program\.sh:\/usr\/local\/bin\/media-program\.sh:ro/);
    assert.match(content, /:\/media\r?\n/);
  });

  test(`${composeFile} enforces restream keyframes for external RTMP platforms`, () => {
    const content = readFileSync(join(process.cwd(), composeFile), "utf8");

    assert.match(content, /RESTREAM_TRANSCODE: \$\{RESTREAM_TRANSCODE:-true\}/);
    assert.match(content, /RESTREAM_KEYFRAME_SECONDS: \$\{RESTREAM_KEYFRAME_SECONDS:-2\}/);
    assert.match(content, /RESTREAM_VIDEO_FPS: \$\{RESTREAM_VIDEO_FPS:-30\}/);
    assert.match(content, /-c:v libx264/);
    assert.match(content, /-g "\$\$restream_gop"/);
    assert.match(content, /-keyint_min "\$\$restream_gop"/);
    assert.match(content, /-sc_threshold 0/);
    assert.match(content, /-force_key_frames "expr:gte\(t,n_forced\*\$\$RESTREAM_KEYFRAME_SECONDS\)"/);
    assert.match(content, /RESTREAM_TRANSCODE:-true/);
  });

  test(`${composeFile} runs two independent external restream outputs`, () => {
    const content = readFileSync(join(process.cwd(), composeFile), "utf8");

    assert.match(content, /media-restreamer:/);
    assert.match(content, /media-restreamer-secondary:/);
    assert.match(content, /RESTREAM_TARGET_URL: http:\/\/app:3000\/internal\/stream\/restream-target\n/);
    assert.match(content, /RESTREAM_TARGET_URL: http:\/\/app:3000\/internal\/stream\/restream-target-secondary\n/);
    assert.match(content, /Starting secondary external restream output/);
  });
}
