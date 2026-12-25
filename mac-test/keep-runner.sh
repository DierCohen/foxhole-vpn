#!/bin/bash
# The runner's own connections to GitHub kept on the network as it is, whatever the tests route: host routes for where
# it's connected to now, and for the names it uses. "again": the same once more, after a network change took them, or left them by the other network's router
gw=$(netstat -rn -f inet | awk '$1=="default" && $4 !~ /utun/ {print $2; exit}'); list=$RUNNER_TEMP/kept.txt
if [ "$1" = again ]; then while read -r ip; do sudo route -n delete -host "$ip" >/dev/null 2>&1; sudo route -n add -host "$ip" "$gw" >/dev/null 2>&1; done < "$list"; exit 0; fi
hosts="github.com api.github.com codeload.github.com pipelines.actions.githubusercontent.com broker.actions.githubusercontent.com results-receiver.actions.githubusercontent.com vstoken.actions.githubusercontent.com run-actions-1-azure-eastus.actions.githubusercontent.com productionresultssa0.blob.core.windows.net hosted-compute-request-orchestrator-prod-iad-02.githubapp.com hosted-compute-watchdog-prod-iad-02.githubapp.com hosted-compute-watchdog-prod-eus-01.githubapp.com"
of() { dscacheutil -q host -a name $1 | awk '/^ip_address:/{print $2}' | grep -E '^[0-9.]+$'; }
{ sudo lsof -nP -iTCP -sTCP:ESTABLISHED | awk '/Runner|provjob|hosted/{split($9,a,"->"); sub(/:[0-9]+$/,"",a[2]); print a[2]}'
  for h in $hosts; do of $h; done; } | grep -E '^[0-9.]+$' | grep -vE '^(127|10|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.' | sort -u | while read -r ip; do sudo route -n add -host "$ip" "$gw" >/dev/null 2>&1 && echo "kept: $ip"; done | tee /dev/stderr | sed 's/kept: //' > "$list"
[ -z "$STANDIN" ] || { for h in $hosts; do a=$(of $h | head -1); [ "$a" ] && echo "\"$h\":\"$a\""; done | paste -sd, - | sed 's/^/{/; s/$/}/' > "$STANDIN/kept.json"; }
exit 0
