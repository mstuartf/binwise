#!/bin/sh
  # Keeps prompt-history.json in the project root: every prompt and Claude text reply from all
  # sessions in this repo, sorted by time. Runs on each Stop and replaces this
  # session's entries, so re-reading the full transcript never duplicates them.
  input=$(cat)
  transcript=$(printf '%s' "$input" | jq -r .transcript_path)
  session=$(printf '%s' "$input" | jq -r .session_id)
  log="$CLAUDE_PROJECT_DIR/prompt-history.json"
  lock="$CLAUDE_PROJECT_DIR/.prompt-history.lock"

  # Serialise writers when several sessions finish at once
  i=0
  until mkdir "$lock" 2>/dev/null; do
    i=$((i + 1)); [ "$i" -ge 50 ] && exit 0; sleep 0.1
  done
  trap 'rmdir "$lock"' EXIT

  [ -s "$log" ] || echo '[]' > "$log"

  jq -s --arg session "$session" '[
    .[] |
    select(.isMeta != true) |
    (.timestamp // "" | sub("\\.[0-9]+Z$"; "Z")) as $ts |
    if .type == "user" and (.message.content | type) == "string"
       and (.message.content | startswith("<") | not) then
      {session: $session, role: "user", timestamp: $ts, text: .message.content}
    elif .type == "assistant" then
      (.message.content[]? | select(.type == "text")
        | {session: $session, role: "assistant", timestamp: $ts, text: .text})
    else empty end
  ]' "$transcript" > "$log.new.$$" &&
  jq --arg session "$session" --slurpfile new "$log.new.$$" \
    '[.[] | select(.session != $session)] + $new[0] | sort_by(.timestamp)' \
    "$log" > "$log.tmp.$$" &&
  mv "$log.tmp.$$" "$log"
  rm -f "$log.new.$$" "$log.tmp.$$"
