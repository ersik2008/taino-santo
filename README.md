
# Тайный Санта | Secret Santa

**[🎅 Открыть сайт — taino-santo.vercel.app](https://taino-santo.vercel.app)**

[Открыть Mini App в Telegram — @TainoSantoBot](https://t.me/TainoSantoBot?startapp)

[Конфиденциальность](https://taino-santo.vercel.app/privacy) · [Обработка данных](https://taino-santo.vercel.app/data-processing) · [Проверка безопасности](./SECURITY.md)

Мобильное приложение для тайного обмена подарками. Группа собирается по коду, ссылке или QR, проводит жеребьёвку и договаривается о вручении в двух личных чатах. Организатор может запустить общую ёлку с заданиями. Получателю можно оставить текстовую или голосовую капсулу до первого 1 декабря после дня вручения.

[Документация проекта](./Документация%20проекта%20Тайный%20Санта.md) · [Исходное ТЗ](./ТЗ_Приложение_для_обмена_подарками_2.md) · [Утверждённый макет](./design/taino-santo-winter-ui.png)

## Локальный запуск

Понадобятся Node.js 22 или новее, npm и Docker с Linux-контейнерами. Выполняйте команды из корня проекта.

```sh
npm --prefix apps/web ci
npm --prefix apps/telegram-bot ci
npx supabase start
npx supabase status
```

Скопируйте `apps/web/.env.example` в `apps/web/.env.local`. Для сайта укажите `APP_URL=http://localhost:3000`. Возьмите из вывода Supabase адрес API, publishable key и secret или service_role key. Приёмка с подставным Telegram-транспортом использует любое допустимое имя бота, например `TainoSantoLocalBot`.

```sh
npm run dev
```

Откройте [локальный сайт](http://localhost:3000). Для изменений схемы в уже поднятом Supabase выполните `npx supabase migration up`. Если менялась конфигурация Auth, перезапустите локальный проект через `npx supabase stop` и `npx supabase start`. Локальный Supabase включает email-провайдер для временных аккаунтов тестов. Интерфейс предлагает Google и Telegram.

Бота можно запустить отдельно. Для локальной работы задайте `TELEGRAM_POLLING=true`: сервис получает команды через Telegram getUpdates и независимо проверяет очередь уведомлений каждые 5 секунд. После временного сбоя соединения обработка возобновляется автоматически. Этот режим работает, пока запущен процесс бота. Для Render с публичным вебхуком задайте `TELEGRAM_POLLING=false`. Скопируйте `apps/telegram-bot/.env.example` в `apps/telegram-bot/.env`, задайте значения и выполните команду ниже. Проверка здоровья доступна по `GET /healthz`. Прямой вызов обработчика задач требует заголовок `Authorization: Bearer <TELEGRAM_QUEUE_SECRET>`.

```sh
npm --prefix apps/telegram-bot run dev
```

## Переменные окружения

Сайт читает `apps/web/.env.local`, бот — `apps/telegram-bot/.env`. Шаблоны лежат рядом в `.env.example`. Корневой `.env` для этих команд не требуется. В хостинге задайте переменные отдельно для каждого сервиса.

Выполните `npm run check:env` для проверки обоих сервисов или `npm run check:env -- web` / `npm run check:env -- bot` для одного. Команда выводит имена проблемных переменных. Для запуска бота из корня используйте `npm run dev:bot`.

`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — публичный ключ. `SUPABASE_SERVICE_ROLE_KEY`, токен бота и два секрета доступны только серверу. Вход Telegram использует OIDC Client Secret в Supabase Auth, а `TELEGRAM_BOT_TOKEN` используется обработчиком команд бота. Настоящие env-файлы исключены из Git.

## Проверки

Безопасность и обработка данных: `npx supabase db query --file supabase/tests/security_privacy.sql`. Проверяются согласие, квоты, экспорт без чужих сообщений и пар, удаление собственных фотографий из общей ёлки и обезличивание профиля. Все записи откатываются. На публичном стенде `node scripts/check-telegram.mjs https://taino-santo.vercel.app` также проверяет страницы политики, отказ во входе без согласия, защиту от cross-site запросов, лимит тела, экспорт и сохранение отключённых уведомлений после повторного входа.

В настройках хостинга укажите реальные `PRIVACY_OPERATOR_NAME` и `PRIVACY_CONTACT_EMAIL` для страницы политики. Согласие запрашивается отдельно от уведомлений Telegram. В аккаунте доступны выгрузка JSON и удаление без повторного принятия политики. Текущая зарубежная инфраструктура требует отдельного решения вопроса локализации персональных данных для работы в Казахстане; подробности и границы проверки описаны в `SECURITY.md`.

Пары вычисляются на сервере. API определяет участника по проверенной сессии, а функции базы возвращают только его получателя и анонимный входящий чат. Организатор получает только общие счётчики покупок и вручений. Прямой доступ пользовательских токенов к таблицам пар и служебным RPC закрыт. Раскрытие имени Санты возможно после даты вручения при согласии обеих сторон; капсула соблюдает те же правила.

Проверка анонимности: `npx supabase db query --file supabase/tests/anonymity.sql`. Она проверяет шесть участников, организатора, постороннего пользователя, подмену участника и группы, закрытые конверты, права RPC и взаимное раскрытие. Тестовые записи откатываются в одной транзакции.

| Команда | Что проверяет |
| --- | --- |
| `npm run typecheck` | Строгую типизацию сайта, бота и тестов |
| `npm run build` | Production-сборку Next.js и сборку бота |
| `npm test` | Жеребьёвку, повторы и параллельные вызовы очереди Telegram, отменённые задачи, сбои сети и очистки файлов |
| `npm run test:acceptance` | Сквозной прогон с Next.js, локальными PostgreSQL, Supabase Auth и Storage, несколькими аккаунтами и браузерными контекстами |

Транзакционная проверка событий и очереди БД: `npx supabase db query --file supabase/tests/notifications.sql` на локальном Supabase. Она проверяет создание задач жеребьёвки, сообщений, вручения и капсул, дедупликацию, повторные попытки, восстановление временной блокировки и отмену просроченных задач. Все тестовые изменения откатываются. Для проверки Telegram после входа откройте аккаунт → подключение Telegram и нажмите **Start** в боте. Вход через Telegram сам по себе не включает уведомления.

Для приёмки оставьте сайт и Supabase запущенными, установите Chrome и задайте `TELEGRAM_BOT_USERNAME` в локальном окружении сайта. Вместо Chrome можно использовать установленный Playwright Chromium. Выполните `npm --prefix apps/web exec -- playwright install chromium`, затем добавьте `TEST_BROWSER=chromium` в `apps/web/.env.local`. Локальный адрес PostgreSQL по умолчанию использует порт 54322. При необходимости укажите `TEST_DATABASE_URL`. Тест принимает только loopback-адреса. Он создаёт временные аккаунты и группы, а для проверки доступа сдвигает даты тестовых записей в базе. Подставной транспорт Telegram принимает вызовы от настоящего обработчика бота.

Чтобы сохранить снимки проверенных мобильных экранов, задайте `TEST_CAPTURE_DIR` с путём к папке для снимков.

## Публичный стенд

### Telegram Mini App и бот

Mini App использует адрес `/mini`, проверяет подпись `initData` на сервере и сохраняет обычную сессию Supabase в HttpOnly cookies. В нём доступны создание группы, приглашения, профиль, вишлист, жеребьёвка, оба анонимных чата, статусы подарков, ёлка и капсулы. Ссылка `https://t.me/<бот>?startapp=invite_<код>` открывает приглашение внутри Telegram. Текущий аккаунт Telegram связывается с существующим входом OIDC или уже подключённым чатом.

Вход и начальные данные аккаунта и групп приходят одним ответом. Провайдер Telegram размещён в корневом layout и сохраняется при переходах по экранам. Для Telegram Web используются `Secure; HttpOnly; SameSite=None; Partitioned` cookies, чтобы сессия сохранялась внутри iframe при блокировке сторонних cookies. Запрос входа ограничен 12 секундами, а загрузка SDK — 15 секундами с возможностью повторить попытку. `apps/web/vercel.json` задаёт регион `icn1` рядом с Supabase в Сеуле.

Проверка публичного входа: `node scripts/check-telegram.mjs https://taino-santo.vercel.app`. Она создаёт временный аккаунт, проверяет подпись, приглашение, cookies и повторный вход, затем удаляет аккаунт. Для загрузки через Chrome без Git-интеграции подготовьте архив командой `python scripts/package-vercel.py` и выберите `.vercel/taino-santo.zip` в Vercel Drop → Deploy to an existing project. Архив содержит исходный код и статические ресурсы; env-файлы в него не включаются.

Команды бота: `/app`, `/create`, `/join 123456`, `/groups`, `/status`, `/wishlist`, `/notifications`, `/language`, `/help`. В `/status` можно отметить готовность и подтвердить покупку или получение подарка. Кнопки проверяют членство и допустимость действия на сервере. Бот не показывает чужие пары и тексты анонимных сообщений.

Для размещения всего приложения на Vercel задайте также `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_QUEUE_SECRET` в среде `apps/web`. Зарегистрируйте webhook `https://<домен>/api/telegram/webhook` с `allowed_updates=["message","callback_query"]`, установите кнопку меню на `https://<домен>/mini`. В Vault запишите `taino_telegram_url=https://<домен>/api/telegram` и `taino_telegram_queue_secret`. Существующий Supabase Cron вызывает `/jobs` каждую минуту. Постоянный процесс и Render при таком размещении не требуются. Локальный `TELEGRAM_POLLING` выключается перед включением публичного webhook.

В BotFather → Bot Settings → Configure Mini App задайте тот же HTTPS-адрес `/mini` как Main Mini App, чтобы работали ссылки `startapp` и кнопка запуска в профиле. При проверке убедитесь, что после закрытия и повторного открытия сохраняется аккаунт, а приглашение открывает нужную группу. Telegram-вход проверяется тестами подписи, срока действия и подмены данных; команды — тестами прав, подтверждений и повторных нажатий.

### Supabase

1. Создайте проект Supabase. Подключите к нему эту папку командами `npx supabase login`, `npx supabase link --project-ref <ref>` и примените миграции через `npx supabase db push`.
2. В Auth → URL Configuration задайте **Site URL** с HTTPS-адресом сайта на Vercel и добавьте **Redirect URL** `https://<домен-сайта>/auth/callback`. Проверьте настройки регистрации новых пользователей.
3. В Google Cloud создайте OAuth client типа **Web application** и зарегистрируйте показанный в Supabase URL возврата `https://<ref>.supabase.co/auth/v1/callback`. Включите встроенный Google-провайдер в Supabase, укажите Client ID и Client Secret. Используются стандартные данные входа OpenID, профиль и email. Если OAuth-приложение в режиме Testing, проверьте доступ обычными аккаунтами и настройте аудиторию.
4. Создайте бота через **BotFather**. В mini app BotFather откройте **Login Widget**, переключитесь на OpenID Connect Login при необходимости и добавьте тот же URL возврата Supabase. В Supabase Auth создайте Custom OIDC provider `custom:telegram` с issuer `https://oauth.telegram.org`, Client ID и Client Secret из Login Widget, scope `openid profile` и `email_optional=true`. Для самостоятельно развёрнутого Supabase нужен Auth версии 2.196.0 или новее.
5. Оставьте в настройках Data API стандартные публичные схемы. Миграции создают служебную схему `private`, ограничивают вызовы RPC серверным ключом и настраивают приватный `taino-private`. Cron создаётся миграцией и использует Vault для авторизации запросов к Render.

[Google в Supabase Auth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) · [Настройка Telegram OIDC](https://supabase.com/docs/guides/self-hosting/self-hosted-custom-oauth-providers#example-telegram) · [Аудитория Google OAuth](https://support.google.com/cloud/answer/15549945)

### Vercel

Создайте проект Next.js с **Root Directory** `apps/web`. Используйте `npm ci` для установки и `npm run build` для сборки. Переменные среды сайта:

| Переменная | Значение |
| --- | --- |
| `APP_URL` | Канонический HTTPS-адрес сайта, совпадающий с Supabase Auth Site URL |
| `NEXT_PUBLIC_SUPABASE_URL` | URL API проекта Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key проекта |
| `SUPABASE_SERVICE_ROLE_KEY` | Серверный secret key или service_role JWT |
| `TELEGRAM_BOT_USERNAME` | Имя бота в Telegram без `@` |
| `WISH_PRICE_SERPAPI_KEY` | Необязательный серверный ключ для поиска товаров по названию в каталоге Kaspi. Прямые карточки Kaspi проверяются без ключа. |

Сервер проверяет стоимость в валюте группы. Для расчёта ценового ориентира в тенге поиск отправляет название товара в SerpApi и сверяет цены по нескольким подходящим карточкам Kaspi. Если подтверждения нет, желание сохраняется со статусом «Стоимость не подтверждена». Желания дороже лимита помечаются в списке участника, у организатора и у назначенного дарителя. [Документация поиска SerpApi](https://serpapi.com/organic-results)

### Render, BotFather и Cron

Создайте **Web Service** с **Root Directory** `apps/telegram-bot`, командой сборки `npm ci --include=dev && npm run build`, командой запуска `npm start` и Health Check Path `/healthz`. Сервис слушает `0.0.0.0` и предоставленный Render порт.

| Переменная | Значение |
| --- | --- |
| `APP_URL` | Канонический HTTPS-адрес сайта |
| `SUPABASE_URL` | URL того же API Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Серверный secret key или service_role JWT |
| `TELEGRAM_BOT_TOKEN` | Токен Bot API из BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Случайный секрет вебхука, 1–256 символов из `A-Z a-z 0-9 _ -` |
| `TELEGRAM_QUEUE_SECRET` | Отдельный случайный секрет для запроса из Cron |

Вызовите Telegram Bot API `setWebhook` с параметрами `url=https://<сервис>.onrender.com/webhook`, `secret_token=<TELEGRAM_WEBHOOK_SECRET>` и `allowed_updates=["message"]`. Убедитесь через `getWebhookInfo`, что URL зарегистрирован. Настройка Login Widget используется для входа, вебхук принимает команды бота.

В Supabase Vault создайте секреты `taino_telegram_url` с базовым HTTPS-адресом Render и `taino_telegram_queue_secret` с тем же значением, что у `TELEGRAM_QUEUE_SECRET` в Render. Проверьте задание `taino-telegram-queue` в Supabase Cron. Каждую минуту оно проверяет очередь, просроченные события и необходимость очистки файлов. Telegram-подключение в аккаунте приложения завершается вручную через **Start** в боте.

[Render Web Services](https://render.com/docs/web-services#port-binding) · [Telegram Bot API](https://core.telegram.org/bots/api#setwebhook) · [Supabase Cron](https://supabase.com/docs/guides/cron)

### Приёмка на публичном адресе

Публичный URL добавляется после настройки и проверки стенда. На телефонах с 3–6 обычными аккаунтами откройте приглашения по коду, ссылке и QR с камеры, войдите через оба провайдера, проверьте возврат в приглашение и пройдите обмен до статуса получения. Проверьте привязку бота, сообщения и напоминание, в том числе при повторной доставке после холодного старта Render. Проверьте воспроизведение голосовой капсулы после разблокировки в тестовом проекте.

Render Free засыпает после 15 минут без входящего трафика. Пробуждение может занять около минуты. Уведомления остаются в PostgreSQL и получают повторную попытку при временной ошибке. При низкой активности Supabase Free может приостановить проект. Для сдачи стенду требуется семь дней доступности. Для капсул требуется поддерживать базу и приватное хранилище до открытия и последующего просмотра. Vercel Hobby рассчитан на личное некоммерческое использование.

[Render Free](https://render.com/docs/free#spinning-down-on-idle) · [Пауза Supabase Free](https://supabase.com/docs/guides/platform/free-project-pausing) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)

## Устройство проекта

- `apps/web` содержит интерфейс, проверку сессии, алгоритм жеребьёвки, проверки файлов и серверные маршруты. На открытых экранах данные обновляются примерно каждые 2,5 секунды и при возвращении во вкладку.
- `supabase/migrations` содержит схему, политики и транзакционные операции. Запуск обрабатывается под блокировкой группы. API проверяет допуск к конверту, чатам, капсулам и сюрпризу и исключает личные ответы из кэша.
- `apps/telegram-bot` принимает /start и обрабатывает очередь. Задачи выдаются с временной блокировкой, которую можно подобрать после прерванной обработки. При сбое между отправкой Telegram и сохранением её результата возможна повторная доставка.
- Голос сохраняется как моно PCM WAV 16 кГц. Запись ограничена 60 секундами. Для голоса и фотографий используется приватный Storage с лимитом 5 МиБ на файл. Доступ к чтению проходит проверку на сервере.
- Текущий предел в интерфейсе и базе — 64 места. Многопользовательская локальная приёмка проверяет небольшую группу, тест алгоритма охватывает составы из 17 и 64 человек.
- В `apps/web/public/art` лежат `santa.webp`, `envelope.webp` и `tree.webp`. Иллюстрации сгенерированы встроенным ImageGen на основе утверждённого макета. Запросы генерации описывали объёмного Санту справа на снежном синем фоне, а также наклонённый конверт с красной печатью и заснеженную ёлку со звездой без игрушек. Текст, кнопки и изменяемые игрушки рисует интерфейс.

<details>
<summary>Запросы к ImageGen</summary>

`santa.webp`

> Use case: stylized-concept. Produce one 3:2 landscape game environment illustration for the mobile web app Тайный Санта using the supplied approved screenshot solely as style reference. A seamless cobalt-and-royal-blue snowy night landscape fills the frame, falling white flakes, glowing chalet at left below center, snowy firs and plump sculpted snowbanks at the bottom. On the RIGHT HALF a huge irresistible 3D cartoon Santa with soft white sculpted beard, rosy cheeks, a traditional bright red hat and coat, big red mittens, one giving a thumbs up. Santa peers over the bottom snowbank and the right crop can cut his shoulder. Keep the upper left and middle-left blue and legible for separately rendered headline. High-end cozy vibrant 3D Christmas mobile game art. Crisp tactile materials, saturated royal blue, bright red and fresh snow. Image only, absolutely no text, interface, framing or borders.

`envelope.webp` и `tree.webp`

> Use case: stylized-concept. Create an image-only wide two-panel artwork atlas for the Тайный Санта winter mobile game site. The provided Тайный Санта screenshot is solely a visual style reference. Two clearly distinct equal-size halves, precisely split down the middle without line or separator. LEFT: a large sealed 3D off-white airmail envelope with red and blue stripes, decorated by one glossy red wax seal with raised white snowflake, tilted slightly, sitting above sculpted snowy drifts with firs and saturated royal blue sky. RIGHT: a large full-height rich green Christmas fir tree heavily covered with sculpted white and blue snow, lit with a single golden star on top, with no other ornaments, no garlands, no baubles, sitting among snowy drifts beneath royal blue sky. Each object perfectly centered in its own half and comfortably framed. Premium tactile cute cartoon 3D game illustrations with soft shadows, saturated colors and white snow flakes matching reference. No lettering, buttons, UI, banners, cards, screenshots, border, line, or numbers.

</details>
