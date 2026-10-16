# Averion: Sector Zero

Самостоятельная PvE-кампания, выделенная из MoonGame. Сборка не требует соседнего репозитория, сервера основной игры или его инфраструктуры.

Требования: Node.js 24, pnpm 10.33.0, Python 3 для упаковки релиза.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

Игра: http://localhost:4173. Готовый автономный файл: `prototype/dist/sector-zero.html`. Сборка Яндекс Игр: `prototype/dist/yandex/index.html`.

| Команда | Назначение |
| --- | --- |
| `pnpm check` | Сборка, ESLint, TypeScript, все unit/property-тесты, ссылки документации |
| `pnpm smoke:browser:install` | Установка Chromium |
| `pnpm smoke:all` | Браузерные проверки автономной игры, платформы, кампании и мин |
| `pnpm store:shots` | Скриншоты для карточки игры |
| `pnpm release` | Все проверки и ZIP для Яндекс Игр |

[Архитектура и границы выделения](docs/architecture.md) · [Готовность к релизу](docs/release.md) · [Источник](upstream.json) · [Правила разработки](AGENTS.md) · [Лицензия](LICENSE).

Исходный план: [Sector Zero roadmap](https://github.com/MoonGameTechnology/MoonGame/blob/5743e37b3728ed560b2ca443bb01a48be2741c3d/docs/sector-zero-roadmap.md).

[Результаты проверки выделения](docs/validation.md).

[Экономика забегов: изменения, замеры и повторный прогон](docs/run-economy.md).

[Cloudflare: D1, подтверждение почты, облачный прогресс и Android APK](docs/cloudflare.md).
