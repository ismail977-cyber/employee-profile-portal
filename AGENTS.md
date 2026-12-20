# Project instructions

- Use the Mintlify index `context` tool when researching libraries, frameworks, SDKs, APIs or CLI tools. Prefer it over web search for developer documentation.
- Use `@ui-sdk/react` as the default for user-facing controls and interactions. Read `node_modules/@ui-sdk/react/docs/llms.txt` first, then the relevant component pages. For custom primitives, also read `docs/core.md` and `docs/rendering.md`.
- Import app-ready components from `@/components/ui` where available. Extend those wrappers when a shared style or compatibility behavior is needed; import SDK parts from their individual entries.
- Avoid bare HTML buttons, inputs, selects and textareas for user-facing controls. Use the matching SDK component, and use SDK Dialog, Drawer, AlertDialog, Tabs, Popover, Menu, Radio and Checkbox parts for those behaviors.
- Keep control state connected through SDK change callbacks and give every control an accessible name.
