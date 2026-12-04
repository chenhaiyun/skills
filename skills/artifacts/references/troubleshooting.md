# Troubleshooting the watcher

## Out of inotify watches (Linux)

`artifacts status` still says `active` when the watcher has run out of inotify watches. If the log says `cannot watch more directories (ENOSPC)`, every directory the watcher reached after that is unwatched, along with everything under it, including directories that already existed when it started. Raising the limit needs sudo, so ask the user first: `echo 'fs.inotify.max_user_watches = 1048576' | sudo tee /etc/sysctl.d/60-inotify-watches.conf && sudo sysctl --system`, then `systemctl --user restart artifacts`. After the restart the log shows `watching <root>` for each root and no `cannot watch` line, and the catch-up archives missed files told in the last day; run `artifacts upload <file>` for older ones.
