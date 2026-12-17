# Local Plugins Directory

Drop local plugin folders here. Each plugin requires a `plugin.json` manifest and an entry `.js` file.
Plugins are **disabled by default** until explicitly enabled in the Dashboard under **Profiles & Settings / Plugins**.

## Example `plugin.json`

```json
{
  "id": "welcome-greeter",
  "name": "Welcome Greeter",
  "version": "1.0.0",
  "appVersion": ">=1.0.0",
  "entry": "index.js",
  "listens": ["tiktok:follow"],
  "actions": ["emit_overlay_event"],
  "permissions": ["emit_overlay_event"]
}
```

## Example `index.js`

```js
export default function init(api) {
  api.log('Plugin initialized');
  return {
    onEvent(eventName, payload) {
      if (eventName === 'tiktok:follow') {
        api.emitOverlayEvent(`Welcome ${payload.user}!`);
      }
    },
    dispose() {
      api.log('Plugin disposed');
    }
  };
}
```
