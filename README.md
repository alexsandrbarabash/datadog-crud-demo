# Datadog CRUD demo

Простий додаток для практики з Datadog: таблиця задач, CRUD API, метрики, дашборд та email-алерти у коді цього самого репозиторію.

**Стек:** Node.js 24 LTS, Express, SQLite, DogStatsD (`hot-shots`), Datadog Agent, Terraform.

## Дашборд із трьох плиток через GitHub Actions

**Редагуєш `datadog/dashboard.json` → робиш PR → зливаєш у `main` → GitHub Actions створює або оновлює дашборд у Datadog.**

Цей дашборд показує **GET requests**, **POST requests** та **All requests** за логами сервісу `crud-demo-backend`. Це ті самі Query Value плитки, які можна додати через інтерфейс Datadog. У загальному підрахунку є також PATCH, DELETE та інші методи. Фільтр включає Pino-повідомлення `request completed` і `request errored`, тому відповіді 5xx теж рахуються.

### Одноразове налаштування

1. У Datadog створи **Application Key** для користувача з правами `dashboards_read` та `dashboards_write`. Якщо ключ має окремі scopes, додай ці два scopes. API key, який використовується Agent, також потрібен.
2. У GitHub відкрий **Settings → Secrets and variables → Actions → Secrets → New repository secret** і додай:

   | Secret | Значення |
   | --- | --- |
   | `DD_API_KEY` | Datadog API key |
   | `DD_APP_KEY` | Datadog Application Key |

3. Site за замовчуванням — `datadoghq.eu`. Якщо акаунт в іншому site, додай **Actions → Variables → New repository variable**: `DD_SITE`, наприклад `datadoghq.com`. Значення не повинно містити `https://` або `app.`.
4. Злий PR з цим workflow у `main`. Пайплайн запуститься автоматично. Для повторного ручного запуску відкрий **Actions → Datadog dashboard → Run workflow** і вибери `main`.
5. Відкрий завершений workflow run: посилання на створений дашборд буде в **Summary** та в логах кроку **Sync dashboard from JSON**.

Ключі додаються через інтерфейс GitHub; у JSON, Git або повідомленнях вони не потрібні. Локальний `.env` не передається GitHub Actions автоматично.

### Як змінювати дашборд

Редагуй **`datadog/dashboard.json`**: назви плиток — у `definition.title`, фільтри — у `queries[].search.query`, підрахунок — у `compute.aggregation`. Для іншого сервісу заміни `service:crud-demo-backend` у запитах.

```bash
npm run dashboard:check
git add datadog/dashboard.json
git commit -m "Update HTTP requests dashboard"
git push
```

У PR автоматично перевіряються JSON і логіка синхронізації, без ключів та без змін у Datadog. Після злиття у `main` пайплайн застосовує дашборд. Він також реагує на зміни скрипта, workflow і тестів. Зміни лише бекенда не запускають оновлення дашборду.

Це пряме використання **Datadog Dashboards API**, тому для цих трьох плиток не потрібні Terraform CLI, Terraform state чи окремий хмарний backend. Існуюча папка `infra/datadog/` залишається окремим прикладом Terraform для дашборду метрик і monitors. Кожним дашбордом повинен керувати один спосіб розгортання.

### Повторні запуски та межі підрахунку

Перший запуск створює **окремий дашборд**. Наступні знаходять його за стабільною службовою позначкою в описі та оновлюють той самий ID, навіть якщо змінити назву. Ручний дашборд з такою ж назвою не змінюється. Не видаляй і не копіюй службовий рядок `[managed-by:github-actions ...]` в описі: він пов'язує дашборд із цим репозиторієм. Якщо позначка продубльована, пайплайн зупиняється без запису. Зміни цього дашборду вручну в Datadog будуть замінені JSON при наступному розгортанні.

Розгортання виконуються по одному та використовують актуальний `main`, щоб старі запуски не повертали старий JSON. Після мережевого збою під час створення скрипт не повторює POST автоматично: спочатку перевір дашборди у Datadog, потім перезапусти workflow.

Кожна плитка рахує **збережені й доступні для пошуку логи за вибраний період**, а не довічний лічильник. У дашборді можна вибрати Past 1 Day або Custom. Exclusion filters, строк зберігання та доставка логів впливають на повноту числа. Health checks і статичні файли бекенд не логує.

### Локальний запуск без GitHub Actions

Для необов'язкового локального розгортання додай `DD_APP_KEY` до свого `.env` разом із `DD_API_KEY` і `DD_SITE`, потім:

```bash
npm run dashboard:check
npm run dashboard:deploy
```

JSON перевіряється локально, повну схему перевіряє Datadog API під час створення або оновлення. Реальне розгортання потребує твоїх ключів; тести використовують імітацію API й не створюють сторонніх ресурсів.

## 1. Запустити додаток

Потрібен **Node.js 24**. Для метрик також потрібен Docker Desktop, для створення дашборду — Terraform CLI.

У корені репозиторію:

```bash
cp .env.example .env
npm ci
npm start
```

Відкрий **http://localhost:3000**. Спочатку можна працювати без акаунта Datadog: `METRICS_ENABLED=false`.

Одна таблиця `tasks`: `id`, `title`, `completed`, `created_at`. Дані зберігаються у `data/tasks.sqlite` й переживають перезапуск. Таблиця в UI показує до 200 останніх задач.

| Метод | URL | Дія |
| --- | --- | --- |
| GET | `/api/tasks` | Список |
| GET | `/api/tasks/:id` | Одна задача |
| POST | `/api/tasks` | Створення: `{"title":"Learn Datadog"}` |
| PATCH | `/api/tasks/:id` | Зміна: `{"title":"New title","completed":true}` |
| DELETE | `/api/tasks/:id` | Видалення |

`GET /health` — перевірка запуску. `GET /api/config` — стан локального demo mode.

## 2. Підключити Datadog

У своєму Datadog створи API key. Дізнайся **site саме свого акаунта**: наприклад, `datadoghq.eu` для EU чи `datadoghq.com` для US1. Місце проживання не визначає site. Для US3 це `us3.datadoghq.com`.

Заповни локальний `.env`:

```dotenv
DD_API_KEY=your_real_api_key
DD_SITE=datadoghq.eu
DD_ENV=local
METRICS_ENABLED=true
```

Запусти Agent, потім перезапусти додаток, щоб він прочитав новий `.env`:

```bash
docker compose --profile observability up -d datadog
npm start
```

Якщо `npm start` вже працює, спочатку зупини його через Ctrl+C. Додаток шле метрики на `127.0.0.1:8125/udp`; Agent пересилає їх у твій Datadog. У Docker-варіанті Agent також збирає JSON-логи застосунку через змонтований Docker socket; його label задає сервіс `crud-demo-backend`. HTTP-інтерфейс і UDP-порт доступні тільки локально.

Згенеруй перші метрики:

```bash
npm run traffic -- normal 60
```

У Datadog Metrics Explorer знайди `crud_demo.http.requests`. Дай Agent час на відправку та індексацію; це не миттєва доставка. Діагностика:

```bash
docker compose logs --tail=80 datadog
docker compose exec datadog agent status
```

Перевір, що Agent приймає DogStatsD metrics, API key коректний, і site збігається з акаунтом.

## 3. Створити дашборд та алерти з коду

Дашборд **справжній, у Datadog**, а його визначення зберігається в `infra/datadog/`. Terraform також вмикає percentile aggregations для distribution metric — вручну клацати перемикач не потрібно.

Створи Datadog **application key** з правами керувати dashboard, monitor, metric metadata та metric tag configuration. API key і application key — різні ключі. Application key потрібен тільки Terraform, його не потрібно передавати додатку чи Agent.

Після того як перші метрики з'явилися у Datadog:

```bash
cd infra/datadog
cp terraform.tfvars.example terraform.tfvars
```

У `terraform.tfvars` вкажи **свою пошту**, `datadog_site` та `env`. `datadog_site` має збігатися з `DD_SITE`, `env` — з `DD_ENV`.

Передай ключі Terraform через змінні середовища. На macOS/zsh ці команди приховують введення і не записують значення в історію команд:

```zsh
read -rs 'DATADOG_API_KEY?Datadog API key: '
export DATADOG_API_KEY
echo
read -rs 'DATADOG_APP_KEY?Datadog application key: '
export DATADOG_APP_KEY
echo
```

Змінні `DD_API_KEY` для Agent і `DATADOG_API_KEY` для Terraform мають різні назви. Terraform не читає кореневий `.env` автоматично.

```bash
terraform init
terraform fmt -check
terraform validate
terraform plan -out=changes.tfplan
terraform apply changes.tfplan
terraform output -raw dashboard_url
```

План показує, що буде створено. Після `apply` остання команда поверне URL дашборду.

### Що буде на дашборді

| Показник | Як рахуються дані |
| --- | --- |
| Загальна кількість запитів | Сума за вибраний у Datadog проміжок часу |
| Запити за URL і методом | Наприклад, `GET /api/tasks` окремо від `POST /api/tasks` |
| RPS | Запити за секунду за маршрутом і методом |
| p50 / p95 / p99 | Час відповіді сервера у мілісекундах |
| Помилки 5xx | Кількість за маршрутом і методом |
| Error rate | `100 × сума 5xx / сума всіх запитів` за вибраний проміжок |

**Приклад p95:** якщо p95 = 200 мс, приблизно 95% відповідей вклалися в 200 мс.

### Email-алерти

| Monitor | Умова за замовчуванням |
| --- | --- |
| Повільний endpoint | p95 за останні 5 хвилин > 500 мс для пари route + method |
| Серверні помилки | Понад 5 відповідей 5xx за останні 5 хвилин для пари route + method |

Email додається як `@your@email.com` у повідомленнях monitor. Datadog надсилає повідомлення про alert та recovery. SMTP у додатку не потрібен. Якщо лист не приходить, перевір Notification/Events history monitor, правильність адреси, правила організації та spam.

Пороги змінюються в `terraform.tfvars`; потім знову `plan` та `apply`. Немає трафіку — monitors переходять у resolved; ці два monitors не перевіряють доступність сервера.

## 4. Перевірити алерти

Для локального експерименту залиш `DEMO_MODE=true`. У UI є кнопки для звичайних запитів, повільних відповідей і 500. Також можна з кореня репозиторію:

```bash
npm run traffic -- slow 360
npm run traffic -- errors 60
npm run traffic -- normal 360
```

Перша команда протягом 6 хвилин надсилає запити із затримкою 1200 мс, друга створює HTTP 500, третя повертає звичайний трафік. Дочекайся доставки метрик і оцінювання monitors; alert/recovery не з'являються миттєво.

`traffic` лише читає задачі. Симуляція працює через заголовки `x-demo-delay-ms` та `x-demo-fail`; із `DEMO_MODE=false` вони ігноруються. Для ручного прикладу:

```bash
curl -H 'x-demo-delay-ms:1200' http://localhost:3000/api/tasks
curl -H 'x-demo-fail:true' http://localhost:3000/api/tasks
```

## Як усе пов'язано

1. Браузер робить CRUD-запит до Express.
2. Сервер після завершення відповіді записує count, 5xx count і duration distribution.
3. `hot-shots` передає ці значення через DogStatsD UDP до Agent.
4. Agent відправляє їх у Datadog.
5. Dashboard відображає метрики, monitors оцінюють пороги й надсилають email.
6. Terraform створює й оновлює dashboard, monitors, queryable tags та percentile configuration.

### Метрики в коді

| Назва | Тип | Одиниця |
| --- | --- | --- |
| `crud_demo.http.requests` | COUNT | Запит |
| `crud_demo.http.server_errors` | COUNT, включно з нульовими значеннями | Відповідь 5xx |
| `crud_demo.http.duration_ms` | DISTRIBUTION | Мілісекунда |

Теги: `service:crud-demo`, `env:local`, `method`, `route`, `status_class`. Запити `/api/tasks/1` і `/api/tasks/2` групуються як `/api/tasks/:id`. Назви задач, query string та окремі ID у теги не потрапляють. Health checks та статичні файли не рахуються. Вимірюються завершені сервером API-відповіді; обірвані клієнтом запити до цієї метрики не входять.

Count у Datadog запитуємо через `.as_count()`, RPS — через `.as_rate()`. У таблиці dashboard percentile aggregation обчислюється з distribution за весь вибраний проміжок, а не як середнє bucket p95. Відсутність запитів означає відсутність даних; це не доказ, що сервер не працює. UDP не гарантує доставку кожного пакета, тому це моніторинг, а не бухгалтерський журнал.

Бекенд надсилає **custom metrics** і пише JSON-логи через `pino-http`. Docker Agent збирає логи застосунку; окремі APM traces тут не ввімкнені. Custom metrics, percentile aggregations та логи враховуються за умовами твого Datadog-плану.

## Структура

```text
src/app.js                         CRUD і тестові затримки / помилки
src/db.js                          одна SQLite-таблиця
src/metrics.js                     count і distribution metrics
src/server.js                      запуск і завершення
public/                            проста таблиця у браузері
scripts/traffic.js                  генератор запитів
test/app.test.js                    HTTP, SQLite persistence, реальний UDP receiver
infra/datadog/main.tf               метрики та monitors
infra/datadog/dashboard.json.tftpl   dashboard definition
infra/datadog/terraform.tfvars.example  email, site, env, пороги
compose.yaml                       Agent та опціональний app-контейнер
```

## Додатково: усе в Docker

Замість локального `npm start`:

```bash
docker compose --profile app --profile observability up --build -d
```

Додаток у контейнері використовує hostname `datadog`, локальний додаток — `127.0.0.1`. Не запускай обидва додатки одночасно на порту 3000. SQLite у контейнері зберігається в named volume `tasks-data`; локальний запуск має окремий файл у `data/`.

## Перевірка

```bash
npm test
terraform -chdir=infra/datadog fmt -check -recursive
terraform -chdir=infra/datadog validate
```

Під час підготовки репозиторію **8 тестів пройшли**: повний CRUD через HTTP, валідація, некоректний JSON, реальні UDP-пакети метрик, нормалізація маршрутів, затримки/500, вимкнення demo mode, фільтрація health/static та збереження SQLite.

`terraform init` і перевірка форматування пройшли. Повну `terraform validate` у середовищі підготовки заблокувало обмеження Unix sockets для provider plugin. `plan/apply`, запуск Docker, live dashboard та доставка email потребують локального запуску й акаунта Datadog; вони тут не перевірені. Візуальна перевірка UI у браузері також була недоступна через ізоляцію локального сервера.

## Завершити експеримент

Зупини додаток через Ctrl+C, Agent — командою `docker compose down`. Це зберігає дані задач. `terraform destroy` у `infra/datadog` видаляє створені цим Terraform state dashboard, monitors та конфігурацію метрик; спочатку переглянь план видалення.

## Межі демо

Це локальний навчальний додаток без авторизації. Перед публічним розміщенням потрібно додати авторизацію, обмеження трафіку й вимкнути demo mode. `.env`, `terraform.tfvars`, SQLite і Terraform state виключені з Git. Metric tag configuration діє для всього акаунта за назвою метрики; керуй цими назвами з одного Terraform state, навіть якщо додаєш інші env.

## Офіційна документація

- [DogStatsD](https://docs.datadoghq.com/developers/dogstatsd/)
- [Distribution metrics і percentiles](https://docs.datadoghq.com/metrics/distributions/)
- [Datadog Terraform provider](https://registry.terraform.io/providers/DataDog/datadog/latest/docs)
- [Metric tag configuration](https://registry.terraform.io/providers/DataDog/datadog/latest/docs/resources/metric_tag_configuration)
- [Dashboard as JSON](https://registry.terraform.io/providers/DataDog/datadog/latest/docs/resources/dashboard_json)
- [Metric monitor](https://docs.datadoghq.com/monitors/types/metric/)
