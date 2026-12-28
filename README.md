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
| `pnpm smoke:chapters` | Новая игра и продолжение из меню во всех шести главах |
| `node prototype/upgradetest.mjs /path/to/old/sector-zero.html` | Продолжение сохранений из доверенной предыдущей сборки |
| `node prototype/trainingtest.mjs` | Все 12 этапов обучения на двух размерах экрана |
| `pnpm test:economy` | 48 сценариев экономики на шести картах |
| `node prototype/aitrace.mjs trace.json` | Воспроизвести решения ИИ в каждой из шести глав |
| `pnpm store:shots` | Скриншоты для карточки игры |
| `pnpm release` | Все проверки и ZIP для Яндекс Игр |

[Предрелизная проверка от 20 декабря](docs/pre-release-2026-12-20.md) · [Архитектура и границы выделения](docs/architecture.md) · [Готовность к релизу](docs/release.md) · [Источник](upstream.json) · [Правила разработки](AGENTS.md) · [Лицензия](LICENSE).

[Завет Единения](docs/history/covenant-of-unity.md) · [Задачи по обучению](docs/history/campaign-backlog.md) ·
[План кампании](docs/history/sector-zero-roadmap.md) · [Карты](docs/history/sector-zero-map-concepts.md) · [Экономика](docs/history/sector-zero-economy-roadmap.md) · [Яндекс Игры](docs/history/yandex-games-roadmap.md). В архиве сохранены исторические пути и решения на момент разделения.

[Проверка ПК-обёртки](desktop/README.md) использует локальную сборку кампании. Для дополнительного прогона обучения выполните `node prototype/trainingtest.mjs` после сборки.

[Результаты проверки выделения](docs/validation.md).

[Экономика забегов: изменения, замеры и повторный прогон](docs/run-economy.md).

[Cloudflare: D1, подтверждение почты, облачный прогресс и Android APK](docs/cloudflare.md).

[Автономный APK для RuStore, покупки и реклама с наградой](docs/rustore.md).

[Проверка поздних глав, часов Роя и боевых предупреждений](docs/campaign-clock.md).
