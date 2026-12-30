# Job status dashboard

A static page that shows job application status for any date you pick. The data lives in Supabase and needs a sign-in to read.

- `index.html`, `app.js`, `style.css`: the page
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

`todo` is the full list of open items. Any item left out is closed on that date.
