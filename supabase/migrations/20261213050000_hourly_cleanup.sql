-- Run the 30-day cleanups every hour instead of once a day, so Google's
-- place details (names, addresses, labels, locations) are never kept more
-- than 30 days, rather than up to a day past that.
select cron.alter_job((select jobid from cron.job where jobname = 'tables-housekeeping'), schedule := '17 * * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'places-cache-housekeeping'), schedule := '27 * * * *');
