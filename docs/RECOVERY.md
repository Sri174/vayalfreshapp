Run npm run backup from the project root. Keep the printed backup in encrypted off-host storage with restricted access. Schedule daily and before upgrades. Backups contain confidential application data. Test restore monthly.

Stop the API. Run npm run restore -- backup-123.sqlite recovered.sqlite with the actual filename. This refuses to overwrite files. Set VAYAL_DB=recovered.sqlite in .env and restart the API. Check /health/ready, coverage and offer counts before reopening access. Preserve the original file for investigation. To roll back, stop the API and restore the previous VAYAL_DB setting. Use the release matching the restored schema.

Monitor GET /health/live and /health/ready every minute. Investigate repeated 503s, disk space and JSON error logs. External alerts require deployment configuration.
For the local OTP sandbox, use $env:VAYAL_DB="vayal-local.sqlite" before invoking the backup command. Restore into a separate directory with a fresh filename for verification. Local mode always uses vayal-local.sqlite and ignores VAYAL_DB. Do not mix local test backups and live databases.
