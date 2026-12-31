# Job status dashboard

A static page that shows job application status for any date range you pick. The data lives in Supabase and needs a sign-in to read.

- `index.html`, `app.js`, `charts.js`, `style.css`: the page (Summary and Details)
- `config.js`: Supabase project address and publishable key (both are public values)
- `supabase/schema.sql`: tables, access rules and the function that saves a day's results
- `vendor/supabase.js`: supabase-js 2.121.0

This repository is public. Do not commit job data, email addresses or secret keys.

## Set up
1. Run `supabase/schema.sql` in the Supabase SQL editor.
2. Add your email: `insert into private.dashboard_viewers values ('you@example.com');`
3. In Supabase, open Authentication, then Users, then Add user. Use the same email and choose a password.
4. Serve the folder with any static host, or run `python3 -m http.server` and open http://localhost:8000.

## Save a day's results
Run this in the SQL editor. Running it again for the same date replaces that day's values.

```sql
select private.sync_job_status('{
  "date": "2027-01-31",
  "applications": [{"id": "1", "round": 1, "company": "Example", "role": "Data Scientist", "location": "Pune", "posted": "1 day before"}],
  "status": [{"id": "1", "status": "Sent", "applicants": 120, "opened": 14, "early": true}],
  "checks": [{"at": "2027-01-31T08:35:00+05:30", "total": 10, "actions": 2}],
  "todo": [{"kind": "Follow up", "item": "Example", "detail": "Send a message."}]
}');
```

Other keys are `events` (viewed, contacted and so on), `messages` (recruiters who wrote to you), `interviews` (each company with its rounds) and `daily`.

Each interview carries the `channel` you applied through, and `applied_on`, `application_id`, `sent_by` and `via` when known, so the filters apply to it.

On Naukri, an action is often stamped with the time of applying. Its real date is then the `modified` time of the "Applied" status, so send that one in `events`.

The tiles and tables follow the From and To dates. The charts always cover the 12 months that end on the To date. Daily shows the last 30 days instead, for applications and recruiter actions.

Interview rounds count as attended unless they were moved or you wrote that you could not join. Interview results are always the latest ones, not those of the picked date. With no next round or offer 30 days after the last round, the page shows the process as not selected at that round. `relevant` is false for jobs outside your profile, such as data engineering. `channel` is `Naukri`, `Naukri Direct` for a company link opened from Naukri, `LinkedIn` for LinkedIn Easy Apply, `Referred` when someone at the company referred you, or `Others` for a career site found any other way. A message `source` of `Naukri` counts as Naukri, `Referral` counts as Referred, anything else counts as Others. A message with kind `Referral` is the referral itself, and `replied_on` is the day you applied. `match` is the share of the requirements named in the job description (skills, tools and years of experience) that the resume shows, as a whole percentage, and `match_note` says how it was counted and what is missing. Leave both out when the description was not read. The comment above the function in `supabase/schema.sql` lists every field.

For a large load, import a CSV with the columns `id` and `payload` into `private.sync_inbox`, then run `select private.sync_job_status(payload::jsonb) from private.sync_inbox order by id;` and empty the table.

`todo` is the full list of open items. Any item left out is closed on that date.

Details also lists the companies and roles you want, from `target_companies` and `target_roles`. You can add and remove them on the page.
