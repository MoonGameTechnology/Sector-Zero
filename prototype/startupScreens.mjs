export const startupScreens = `<section id="startup-error" hidden role="alert" aria-labelledby="startup-title">
  <h1 id="startup-title" data-i18n="startup.failed.title"></h1>
  <p data-i18n="startup.failed.body"></p>
  <code id="startup-code"></code>
  <button id="startup-retry" type="button" data-i18n="startup.retry"></button>
</section>
<section id="server-wait" hidden role="status" aria-live="polite" aria-atomic="true">
  <h1 data-i18n="startup.server.connecting"></h1>
  <p hidden data-i18n="startup.server.retrying"></p>
  <button hidden type="button" data-i18n="startup.server.use-default"></button>
</section>`;
