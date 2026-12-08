#!/bin/bash
# usage: chat.sh "<message>" [sessionId]  -> prints sessionId, tool calls and final text (waits up to 4 min)
BASE=${BASE:-http://localhost:3200}
if [ -z "$2" ]; then
  SID=$(curl -s -X POST $BASE/eve/v1/session -H 'content-type: application/json' -d "$(python3 -c 'import json,sys;print(json.dumps({"message":sys.argv[1]}))' "$1")" | python3 -c 'import json,sys;print(json.load(sys.stdin)["sessionId"])')
else
  SID=$2
  curl -s -X POST $BASE/eve/v1/session/$SID -H 'content-type: application/json' -d "$(python3 -c 'import json,sys;print(json.dumps({"message":sys.argv[1]}))' "$1")" >/dev/null
fi
echo "session $SID"
curl -s -N -m 240 $BASE/eve/v1/session/$SID/stream | TURN=${TURN:-turn_0} python3 -u -c '
import json,sys,os
want=os.environ["TURN"]
text=[]
for line in sys.stdin:
  try: o=json.loads(line)
  except: continue
  if "progress" in o:
    p=o["progress"]
    if p.get("type")=="content.delta": text.append(p["data"].get("delta",""))
    continue
  for f in o.get("facts",[]):
    t=f["type"]; d=f.get("data",{})
    tid=(f.get("scope") or {}).get("turnId") or d.get("turnId")
    if tid and tid!=want: continue
    if t in ("call.requested","call.started","call.settled","interaction.requested","turn.settled","turn.paused","turn.failed"):
      s=json.dumps(d)[:300]
      print(t, s)
    if t in ("turn.settled","turn.paused","turn.failed"):
      print("TEXT:", "".join(text)[-2500:]); text=[]
      sys.exit(0)
'
