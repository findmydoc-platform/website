# Admin E2E

- For existing shared journeys, use `executeAdminJourney(...)` and avoid duplicating selectors.
- Limit smoke specs to login, reachability and one small success path per area.
- Use dedicated regression specs for long dependency chains and multi-collection flows.
- Add admin collection flows useful for guides or reuse to the shared journey registry before adding ad hoc capture logic.
