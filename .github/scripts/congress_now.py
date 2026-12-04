"""Which Congress and session the nightly sync should target, from the date.

Mirrors congressForDate() in lib/bill-status.ts: each Congress starts Jan 3 of
an odd year (119th: 2025, 120th: 2027); session 1 runs in the odd year,
session 2 in the even year. Before Jan 3 of an odd year the old one still sits.

Prints shell assignments for $GITHUB_ENV:
  CONGRESS      sitting Congress (bills are synced for it)
  S1_CONGRESS   Congress of the latest session 1 that has started
  S2_CONGRESS   Congress of the latest session 2 that has started
  PREV_CONGRESS previous Congress while it may still change (first 95 days of
                a new Congress: late signatures, vetoes, final actions); else ""
The vote jobs are keyed by session number, so in Jan 2027 the "session 1" job
reads the 120th's first session and the "session 2" job the 119th's last.

TODAY=YYYY-MM-DD overrides the date (tests).
"""
import datetime, os

d = datetime.date.fromisoformat(os.environ["TODAY"]) if os.environ.get("TODAY") else datetime.datetime.now(datetime.timezone.utc).date()
y = d.year
odd = y % 2 == 1
started_this_year = odd and (d.month > 1 or d.day >= 3)
start_year = (y if started_this_year else y - 2) if odd else y - 1
congress = (start_year - 1789) // 2 + 1
session = 1 if (odd and started_this_year) else 2
early_new_congress = session == 1 and (d - datetime.date(start_year, 1, 3)).days < 95

print(f"CONGRESS={congress}")
print(f"S1_CONGRESS={congress}")
print(f"S2_CONGRESS={congress if session == 2 else congress - 1}")
print(f"PREV_CONGRESS={congress - 1 if early_new_congress else ''}")
