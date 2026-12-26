# Dharti OS: Master Plan

**Odoo x FLUX Lucknow Hackathon '26, 26–27 December 2026.** Problem: Agri Equipment Rental Management System.

**Status: built and tested.** This file now describes what is really in the folder. Start with [README.md](README.md) to run it, and [docs/Dharti_OS_Judge_Guide.pdf](docs/Dharti_OS_Judge_Guide.pdf) to prepare for judges.

| Part | Status |
|---|---|
| Landing page, sign up, sign in, dark mode | Done |
| Hindi and English on every screen, form and bill | Done, and a test fails if an English word is left |
| Voice notes to words | Done, on our own computer. Hears about 8 words in 10 correctly |
| Missed calls from the office phone | Done, in the Android app |
| Office, owner, mechanic, operator and farmer screens | Done |
| Backend, 95 API addresses, 38 tables | Done |
| Rain chances for any month in the next year | Done |
| Date and time slot when booking, with free machines shown | Done |
| Office can cancel with a written message, such as "no machine is free" | Done |
| Add machines, new types of machines, tools and rates | Done, from the Machines page |
| Own login ID and password for every person | Done. Demo login buttons show only with sample data |
| Fair queue, planner, no-double-booking rule | Done |
| Two trained models, tested on unseen data | Done |
| Operator app with no signal | Done, installs from the browser |
| Tests | 144 backend and 117 browser tests pass |
| Android app, all five roles | Done: [download/Dharti.apk](download/Dharti.apk) |
| Online payment | Done, but it needs your own Razorpay keys. Without them, a UPI QR code or cash |
| Hosting | Docker and Render files are ready. Not put online yet |
| WhatsApp, sending and receiving | Done, but real messages need your own Meta keys. Without them, messages are saved and shown to staff |

### What changed from the first plan

| First plan | Now | Why |
|---|---|---|
| Paid AI service to read messages | **Our own trained model** | Free, works offline, and we can explain it |
| Cloud speech to text | **Vosk Hindi model on our own computer** | Free, private, needs no internet |
| Separate job queue library | A small worker thread using PostgreSQL | One less thing to install and explain |
| Separate web and operator projects | One web project | Shared design, one build |
| Farmers have no login | Farmers can sign up with a mobile code | They can book and see bills themselves. Calling still works |
| Route service for distances | Straight line × 1.3 at 20 km/h | Works offline |
| Basic dashboard | Landing page, maps, dark mode, tractor mascot, animations | Stronger first impression |

---

## 1. The problem in simple words

Dharti Agri Rentals hires out 8 tractors, 5 seed drills, 2 harvesters, 2 straw reapers and small tools to 1,200 farmers in 40 villages, with 10 operators. It runs on phone calls, a diary and a khata.

| Today | Result |
|---|---|
| Requests come by call, missed call and voice note | Bookings are forgotten |
| Only the manager can read the diary | One machine is promised to two farmers |
| Area and hours are written on paper | Arguments at payment time |
| Dues are kept in a khata | Money comes late or never |
| No numbers per machine | The owner can't see profit or loss |

---

## 2. Our solution

**Request → fair queue → schedule → operator records the work → farmer confirms → bill → khata → owner dashboard**

### The four things that should win it

| # | Feature | Why judges will remember it |
|---|---|---|
| 1 | **The database itself refuses a double booking** | We can prove it live by trying to break it |
| 2 | **A fair queue everyone can see** | It answers the sarpanch's cousin. Nobody can jump silently |
| 3 | **Rain-aware planning on real data** | The seed drill rush is predicted from 87 years of Indore rain |
| 4 | **One tap on "Breakdown" fixes the day** | Mechanic alerted, jobs moved, farmers told in Hindi |

### Details most teams will miss

1. **Seed drills are the real limit.** A drill job needs a drill, a tractor and an operator. With 2 operators away there are 8 tractors and 8 operators, but only **5 drills**, so only 5 drill jobs can run at once.
2. **"12 bigha" and "3 acres" may both be honest.** Sources put a Madhya Pradesh bigha anywhere from about 0.275 to 0.4 acre, so 12 bigha is 3.3 to 4.8 acres. The bigha size must be set per village and the field saved in acres.
3. **The rotavator is billed by the hour, not by area.** The real dispute is the hour stuck in mud, so stuck time is recorded separately with a reason.
4. **Machine hire for farming has no GST,** so the document is a bill without GST lines. Don't add 18% out of habit.

---

## 3. Tech stack

| Layer | Choice | Why this one |
|---|---|---|
| Language | **TypeScript 7** (front), **Python 3.13** (back) | The planner and ML libraries are Python |
| Web app | **React 19 + Vite 8** | Fast, and shared with the operator app |
| Routing and data | **TanStack Router + TanStack Query** | Typed pages, caching, live refresh |
| Design | **Tailwind CSS 4 + Radix**, our own components | Our own look, not a template |
| Animation | **Motion 15** | Few, useful movements. Respects "reduce motion" |
| Forms | **React Hook Form + Zod 4** | Strong input checks |
| Charts and maps | **Recharts 3**, **MapLibre GL 6 + OpenFreeMap** | Free, no key |
| Hindi and English | **i18next** | Farmers and operators see Hindi first |
| Phone app | **Capacitor 9** Android app, and the site also installs as a **PWA** | One codebase, same design |
| Offline storage | **Dexie 4** (IndexedDB) | Saves work with no signal, then sends it |
| Backend | **FastAPI + Pydantic 2** | Fast, typed, automatic API page at `/docs` |
| Database | **PostgreSQL 18 + PostGIS** | Blocks double bookings itself, measures field area |
| Database access | **SQLAlchemy 2.1 + Alembic + psycopg 3** | Safe queries and versioned tables |
| Background work | Worker thread + PostgreSQL `SKIP LOCKED` | Messages and reminders without Redis |
| Live updates | **Server-Sent Events + LISTEN/NOTIFY** | Every open screen changes at once |
| Planner | **Google OR-Tools CP-SAT 9.15** | Proper optimisation, not nested loops |
| ML | **LightGBM 4.7 + scikit-learn 1.10** | Rain date, and reading messages |
| Passwords | **Argon2** | Current best practice |
| Tests | **pytest**, **Playwright**, **axe** | Rules, full journeys, accessibility |

### Why some popular choices are missing

- **SQLite, MongoDB:** neither has PostgreSQL's built-in rule that rejects overlapping bookings.
- **Next.js:** the backend is Python, so its server side would sit unused.
- **Redis, Kafka, microservices:** more setup and no visible value for 1,200 farmers.

---

## 4. Architecture

```mermaid
flowchart LR
  F[Farmer: call, WhatsApp, own page] --> API
  O[Office screens] --> API
  M[Operator app<br/>works offline] -- sync --> API
  W[Owner dashboard] --> API
  API[FastAPI] --> DB[(PostgreSQL 18 + PostGIS)]
  API --> S[Planner: fair queue + CP-SAT]
  API --> R[Rain model: LightGBM]
  API --> T[Message reader: scikit-learn]
  DB --> J[Worker thread]
  J --> WA[WhatsApp or phone simulator]
  DB -- NOTIFY --> L[Live updates to every screen]
  OM[Open-Meteo rain data] --> R
```

**Rule:** the core flow works with the internet off. Only map pictures, new rain data, the microphone and real WhatsApp need it.

### Folders

```
dharti/
  web/src/
    pages/       landing, sign in, sign up, public queue, public bill
    office/      office, owner and mechanic screens
    operator/    operator app and its offline store
    farmer/      the farmer's own page
    ui/          buttons, tables, charts, map, mascot
    lib/         API calls, login state, theme, languages
  web/e2e/       browser tests
  backend/app/
    routers/     API addresses
    services/    planner, billing, field work, messages, rain, voice notes, calls
    ml/          training code, data, trained models, scores
    models.py    every table
    security.py  passwords, sessions, roles
    seed.py      sample data
  backend/migrations/   table versions
  backend/tests/        backend tests
  docs/                 judge guide
  setup.ps1  start.ps1  build-app.ps1  Dockerfile  docker-compose.yml  render.yaml
```

---

## 5. Users

| Role | Uses | Can do |
|---|---|---|
| Office staff | Web | Requests, farmers, bookings, schedule, tools, payments |
| Operator | Phone app, Hindi first | Today's jobs, record work, diesel, report breakdown |
| Mechanic | Web on phone | Breakdowns, services, spare parts |
| Owner | Web | Everything, plus dashboard and queue overrides |
| Farmer | Own page, or no login at all | Books a machine, sees bills and khata. Without an account: gets Hindi messages, opens a bill link, sees the public queue |

Every permission is checked on the backend. Hiding a button is not security. The checks are in `backend/app/security.py`.

---

## 6. Database design

38 tables, all in `backend/app/models.py`.

| Group | Tables |
|---|---|
| People and login | `app_user`, `login_session`, `login_attempt`, `otp` |
| Farmers and land | `village`, `farmer`, `farmer_group`, `field` |
| Booking and planning | `request`, `machine_type`, `service`, `booking`, `resource`, `allocation`, `plan` |
| Field work | `job_log`, `job_pause`, `diesel_fill`, `sync_action` |
| Tools and workshop | `tool`, `tool_loan`, `service_rule`, `service_log`, `spare_part`, `breakdown` |
| Money | `invoice`, `invoice_line`, `payment`, `online_payment`, `khata_entry`, `operator_pay`, `loan_emi`, `subsidy_claim` |
| Other | `rain_day`, `rain_forecast`, `message`, `setting`, `audit_log` |

The two most important ones: `allocation` (which machine or person is busy, and when) and `khata_entry` (never edited or deleted, a database trigger refuses it).

Use `NUMERIC(12,2)` for money, never floats. Store times with a timezone.

### The rule that makes double booking impossible

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE allocation (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  bigint NOT NULL REFERENCES booking(id),
  resource_id bigint NOT NULL REFERENCES resource(id),
  during      tstzrange NOT NULL CHECK (NOT isempty(during)),
  status      text NOT NULL DEFAULT 'held'
              CHECK (status IN ('held', 'done', 'released')),
  CONSTRAINT no_double_booking
    EXCLUDE USING gist (resource_id WITH =, during WITH &&)
    WHERE (status <> 'released')
);
```

- A seed drill job adds **three rows** (drill, tractor, operator) in one transaction. If any one clashes, none is saved.
- `during` covers travel plus work, so driving time is protected too.
- When rain or a breakdown moves a job, mark the old rows `released` and add new ones **in the same transaction**.

**Tested:** a second job sharing only the tractor is rejected (error `23P01`) with nothing half-saved. The API turns that into a friendly 409 message.

---

## 7. The scheduler

### Step 1: fair order

1. Each request gets a ticket number when it is received.
2. Bookings are placed in ticket order, each in the earliest slot that fits, including travel.
3. A later ticket may use a gap **only if it delays nobody ahead of it**.

This gives every farmer a "fair slot". It works without the optimiser too.

### Step 2: save travel, keep the promise

CP-SAT then rearranges jobs to cut driving, under one public promise:

> **"Same day, and never more than 1 hour later than your fair slot."**

**What we measured** in 20 simulated rushes with the final code (20 seed drill bookings, 5 drills, tractor at 20 km/h):

| Promise to farmers | Travel saved | Time to solve |
|---|---|---|
| Nobody moves even 1 minute | 0% | under 0.1 s |
| **Up to 1 hour later, same day** | **0% to 19%, average 8%** | **under 0.1 s** |
| Up to 2 hours later, same day | 6% to 25%, average 15% | under 0.1 s |

Two hours would save more driving, but we chose the stronger promise to farmers. When many job types mix on one day, the saving is close to zero. These are simulated fields, so say "in our simulation" to judges.

### Queue rules

- The public page shows ticket, village, service, date and status. Farmer names are shortened, such as "Ramesh P."
- Only the owner can override the order, and must type a reason. The change appears on the public page.
- **Groups do not get a better place in the queue.** Twenty families get twenty tickets, and everyone pays the same rate.
- **A farmer may ask for a morning, midday or afternoon slot.** The planner starts the job in that slot, or on the next day that has room.
- When rain stops work, affected jobs keep their ticket numbers and go first when work restarts.

### Breakdown flow

Operator taps **Breakdown** → machine is blocked → mechanic gets an alert → its waiting jobs are freed, keep their tickets, and those farmers are told about the delay → staff press Plan and approve → farmers get a Hindi message with the new time.

---

## 8. AI and model training

We trained two small models ourselves. Training: `python -m app.ml.train`. Scores are saved in `backend/app/ml/artifacts/report.json`.

### Model 1: what does this message ask for?

- **Job:** read "kal 12 bigha me soyabean ke liye seed drill chahiye" and fill in the service.
- **Method:** text is cut into short letter groups (TF-IDF), then logistic regression picks one of six answers. Letter groups cope with spelling mistakes and with Hindi, Hinglish and English.
- **Area, unit, crop and date** are found by simple rules, because rules are more reliable for numbers.
- **Training:** 9,000 phrases that our own code generated. **Test:** 120 separate messages written by hand.

| Score | Result |
|---|---|
| Correct on 120 test messages | **99.2%** (119 of 120) |
| Random guessing | 16.7% |

**Be honest:** these are messages we wrote, not real farmers' messages. Real ones will score lower. That is why **staff always check and press Confirm**.

### Model 2: when will the rain cross 100 mm?

- **Why:** farmers sow soybean after 100 mm, and then everyone wants a drill in the same five days.
- **Data:** real daily rain for Indore, 1940 to 2026, from Open-Meteo.
- **Method:** LightGBM. Three models give an early, likely and late date. A fourth says "within 7 days, yes or no".
- **Split by year:** trained on 1940–2005, tested on 2006–2026. Never random.

| On 21 seasons it never saw | Simple guess | Our model |
|---|---|---|
| Average error of the date | 4.4 days (calendar) | **3.9 days** |
| Real date fell inside our range | n/a | **85%** |
| "Rush within 7 days" correct | 75% (always saying no) | **89%** |
| Rushes it caught | 0% | **67%**, with 3% false alarms |

**We tried to beat it.** On 26 December 2026 we added daily heat, humidity, wind and pressure from the same source. The warning went from 89% to 90%, false alarms rose from 3% to 5%, and the date got worse (4.2 days off instead of 3.9). So we kept the simpler model.

**Why not 97%?** Nobody can forecast monsoon rain days ahead with 97% accuracy. A team that claims it has probably tested on its own training data. Say this to judges: it shows you understand ML.

**Facts for the pitch:** the usual day is 29 June, and 8 years out of 10 it falls between 18 June and 11 July. In 2026 it was **29 June**.

### Rain chances for any month

- **Why:** sowing rain matters in June, but wheat harvest, spraying and tractor work need the weather in other months too.
- **What it shows:** the chance of rain for this month and up to 12 months ahead, how much usually falls, and which weeks are wetter. For the days left in this month it uses the live weather forecast.
- **Method:** the share of past years with rain in the same week, from every day of Indore rain since 1940.
- **Score:** on 960 weeks from 2006 to 2025 that it had not seen, it was right about "rain or no rain" **81%** of the time. Always saying "no rain" is right 54%.
- **Honest limit:** nobody can say what will happen on one day three months from now. This is a chance, not a promise.

The tab **Sowing rain in June** has **Play the season**, which plays the real 2026 rain day by day.

### Smart checks without ML

- **Diesel:** litres per engine hour against that machine's usual figure.
- **Field area:** draw the field on the map, and PostGIS works out the acres. The operator can also walk around it with GPS. Phone GPS is not survey grade.

---

## 9. Business rules with examples

| Rule | Example |
|---|---|
| Bigha to acres | 12 bigha × 0.275 = **3.3 acres**, saved once per field |
| Rotavator (₹1,000/hour) | Meter 1204.0 → 1208.5 = 4.5 h. Stuck 1.0 h, not billable. 3.5 h = **₹3,500** |
| Seed drill (₹900/acre) | 4.2 acres = **₹3,780** |
| Harvester (₹2,000/acre) | 4.2 acres = **₹8,400** |
| Small tool (₹300/day) | 1 day + 3 days late = **₹1,200**, late days added automatically |
| Deposit (₹1,000) | Cracked tank ₹400, so **₹600 is returned** |
| Damage above the deposit | The extra goes on the farmer's bill |
| Service due | Last service meter + interval − current meter; warn 25 hours before |
| Machine profit | Income − diesel − repairs − operator pay, with EMI shown separately |
| How busy | Hours worked ÷ hours available |
| After a harvest | Automatically suggest a straw reaper booking, with the stubble-burning warning |
| Reminders | Follow the farmer's expected crop-sale date, then repeat until paid |

### Not given in the problem statement

Tell judges these are our assumptions. The owner can change stuck time, operator pay and road speed on **Team and settings**. The rest are stored in the database.

| Setting | Value we start with |
|---|---|
| Who pays for stuck time | Not billed |
| Straw reaper rate | ₹1,500 per acre |
| Operator pay | ₹100 per hour |
| Service interval | 250 engine hours |
| Tractor road speed | 20 km/h |
| Bigha size | 0.275 acre by default, changed per village |

---

## 10. API

Every address starts with `/api`. The full list, with a "Try it" button, is at `http://127.0.0.1:8000/docs`.

| File in `backend/app/routers/` | Addresses |
|---|---|
| `auth.py` | `POST /auth/login`, `/signup`, `/verify`, `/password`, `/logout`, `GET /auth/me` |
| `office.py` | `/farmers`, `/farmers/{id}/fields`, `/requests`, `/requests/voice`, `/requests/{id}/audio`, `/requests/calls`, `/bookings`, `/bookings/bulk`, `/bookings/{id}/cancel`, `/lookups` |
| `machines.py` | `/machines`, `/machine-types`, `/services`, `/tools`, `/parts`, `/finance/loans`, `/finance/subsidies` |
| `schedule.py` | `GET /schedule`, `POST /schedule/plan`, `/schedule/plan/{id}/apply`, `/schedule/by-hand`, `/schedule/block`, `/schedule/rain-stop`, `/queue/jump`, `/breakdowns` |
| `field.py` | `GET /operator/jobs`, `POST /sync`, `GET /files/{name}` |
| `assets.py` | `/tools`, `/tools/{id}/out`, `/loans/{id}/back`, `/workshop`, `/breakdowns/{id}/fixed`, `/machines/{id}/serviced`, `/parts/{id}/stock` |
| `money.py` | `/bills`, `/bills/{id}/pay`, `/bills/{id}/remind`, `/finance`, operator pay, EMIs, subsidy steps |
| `insight.py` | `/dashboard`, `/reports/{kind}.csv`, `/rain`, `/rain/months`, `/map`, `/messages`, `/team`, `/settings/{key}` |
| `online.py` | Online payment, and the addresses WhatsApp, Razorpay and a call service use |
| `public.py` | `/public/queue`, `/public/bill/{token}`, `/my`, `/my/bookings`, `/events` (live updates) |

**Offline sync:** the phone gives every action a unique ID. The server remembers IDs it has seen, so a repeat changes nothing. All of an operator's actions go through one address, `POST /sync`.

---

## 11. Outside services

| Service | Use | Key needed | If it fails |
|---|---|---|---|
| Open-Meteo | New rain data | No | Stored rain data |
| OpenFreeMap | Map background | No | Pins and routes on plain ground |
| Call service (Exotel, Twilio) | Missed calls on a business number | Your own account | The Android app on the office phone |
| WhatsApp Cloud API | Hindi messages out, farmers' messages in | Your own Meta account | Phone simulator on the Messages page |
| Razorpay payment links | Online payment | Your own Razorpay account | Practice page, UPI or cash |
| UPI QR | Any UPI app, amount filled in | Your UPI ID | Cash |

- **WhatsApp is off by default.** Sample phone numbers are made up and could belong to a real person, so real messages go only to numbers listed in `WHATSAPP_ALLOWED`.
- **Online payment:** the khata changes only when Razorpay itself confirms it, by a signed message or when our server asks. A web page can never mark a bill as paid. The same payment is counted once, even if the news comes five times.
- **Money is never lost:** if the farmer pays cash while the payment page is open, the extra amount becomes their credit in the khata.
- **UPI QR:** money goes straight to the bank, so staff check the bank app and mark it received.
- **Incoming WhatsApp** becomes a request in the inbox, read by our own model, and the farmer gets a Hindi reply. A repeated message is saved once.
- **Voice notes** are turned into words on our own computer with a small Hindi model. On 60 real recordings from Google's FLEURS set it got 80% of words right, so staff can always press play and check. Farm words such as "जुतवाना" that the model does not know are corrected.
- **Missed calls** come in by themselves: the Android app on the office phone sends every call nobody picked up, also when the app is closed. A call service can do the same through a secret web address.
- **A call that staff pick up** is still typed in by staff.
- **Keys** go in `backend/.env`, never in Git.

---

## 12. Screens and design

The look follows our own first-round project, LoopBill: a deep coloured hero, a gradient side menu, soft cards and a friendly mascot. The colours, tractor scene and mascot are new for Dharti.

| Screen | Address | What it shows |
|---|---|---|
| **Landing page** | `/` | Moving tractor scene, "try to promise one tractor twice", villages map, rates. Someone who is signed in goes straight to booking |
| **Sign up, sign in** | `/signup`, `/login` | Farmer account with a mobile code, staff sign in |
| **Public queue** | `/queue` | Tickets, places and reasons. No login |
| **Dashboard** | `/app` | Income, cost, busy hours, dues. Owner only |
| **Requests, Bookings** | `/app/requests`, `/app/bookings` | One inbox, one booking or a whole group |
| **Schedule** | `/app/schedule` | Machines and people by hour, driving shaded |
| **Map** | `/app/map` | Day routes, who is waiting, where money is stuck |
| **Rain** | `/app/rain` | Chance of rain for any month ahead. Second tab: progress to 100 mm, date range, season replay |
| **Machines** | `/app/machines` | Add machines, operators, new types, work and rates |
| **Farmers, Tools, Workshop** | `/app/farmers`, `/app/tools`, `/app/workshop` | Khata and fields, late tools, services and parts |
| **Bills, Pay and loans** | `/app/bills`, `/app/money` | Bills, payments, operator pay, EMIs, subsidy |
| **Messages, Team** | `/app/messages`, `/app/team` | Every message to a farmer, staff accounts, settings |
| **Operator app** | `/operator` | One big button for the next step |
| **Farmer page** | `/my` | Book, see bookings, bills and khata |
| **Farmer's bill** | `/bill/…` | The bill, its proof, and online payment |
| **Phone app** | `/app/phone`, `/my?tab=phone`, `/operator?tab=phone` | QR code and download, inside the same menu. `/phone` is the page for visitors |

| Use | Light | Dark |
|---|---|---|
| Main | Field green | Brighter field green |
| Accent | Haldi yellow | Haldi yellow |
| Problem | Brick red | Soft brick red |

- Fonts: **Baloo 2** for headings and **Mukta** for text. Both have Hindi and English letters and are stored in the app, so they work offline.
- Dark mode has three choices: light, same as the device, dark. It is remembered.
- Every page is tested at laptop and phone size, in light and dark, for errors, overflow and accessibility.
- Status always has a word or icon, never colour alone.

**Sample Hindi message:**
> नमस्ते रमेश जी, आपकी सीड ड्रिल बुकिंग पक्की है। टोकन 14, 30 जून, सुबह 8 बजे, खेत: 3.3 एकड़। धरती एग्री रेंटल्स

---

## 13. What to do in the remaining hours

The build is finished, so use the time on people and practice.

| Order | Task | Who |
|---|---|---|
| 1 | Run the project on the demo laptop and on one backup laptop | Everyone |
| 2 | Read the judge guide. Each member takes one part of the code and learns it properly | Everyone |
| 3 | Each member improves a real part of their area and commits it from their own account | Everyone |
| 4 | Practise the demo five times with a timer | Everyone |
| 5 | Record a backup video of the full demo | One person |
| 6 | Change small things only. No new features in the last three hours | Everyone |

### Suggested split

| Member | Owns | Main files |
|---|---|---|
| A | Database, planner | `models.py`, `services/scheduler.py`, `services/planner.py` |
| B | Office screens | `web/src/office/` |
| C | Operator app, bills | `web/src/operator/`, `services/fieldwork.py`, `services/billing.py` |
| D | Landing page, design, models, demo | `web/src/pages/`, `styles.css`, `backend/app/ml/` |

### Git rules (Odoo asks for them)

- **Every member commits their own work from their own account.** Odoo says one person managing the repository is not enough.
- One branch per change, with a small pull request that another member checks.
- Clear messages such as `fix(queue): show the reason for a jump`.
- Understand every line you commit. If the rules ask which tools you used, answer honestly.

---

## 14. Checklist against the problem statement

Everything below is built. The level shows how important it was.

| Scene | Requirement | Our feature | Level |
|---|---|---|---|
| Before monsoon | Know who, village, field, size, crop, date | Booking form | P1 |
| | No request lost, even a missed call | Request inbox | P1 |
| | Hindi confirmation | Message service | P1 |
| | Field saved once in acres; farmer never repeats it | Farmer and field records | P1 |
| | Twenty families at once | Bulk booking | P2 |
| | WhatsApp voice notes | The voice note is saved, written out as words and read like any message. Staff can play it | P3 |
| 100 mm rain | See free machines and operators, with travel | Schedule board | P1 |
| | Fair order everyone can see | Public queue | P1 |
| | Agreed group rate | We removed this on purpose: one open rate for everyone | P2 |
| | Rain changes plans | Replan | P2 |
| | Never double book | Database rule | P1 |
| Black soil | Meter readings, area, photo | Operator app | P1 |
| | Farmer confirms on screen | Signature on operator's phone | P1 |
| | Bill follows the record | Automatic bill | P1 |
| | Diesel against machine and job | Diesel log | P2 |
| Whitefly | Check out and in with condition | Tool loans | P1 |
| | Automatic late fee, damage from deposit | Tool return | P1 |
| | Who has which tool, who is late | Tools screen | P1 |
| Wheat harvest | Service by engine hours | Service rules | P2 |
| | Spare parts stocked before the season | Parts with minimum stock | P2 |
| | Breakdown reaches mechanic; farmers told | Breakdown flow | P1 |
| | Straw reaper after every harvest | Automatic message to the farmer | P2 |
| Owner | One clear bill, no GST | Invoice | P1 |
| | Reminder until paid | Scheduled reminders | P2 |
| | Cash, UPI, online, pay after crop sale | Payments and khata | P1 |
| | Operator pay | Pay report | P2 |
| | 40% subsidy and EMIs tracked | Simple trackers | P3 |
| | Today, week, season; income and cost per machine | Dashboard | P1 |
| | How busy each machine is, dues by village | Dashboard | P1 |
| | Share the numbers | Export and share link | P2 |

### Odoo's published expectations

| Odoo asks for | How we show it |
|---|---|
| Real-time or dynamic data | Live board, database and rain data; no static JSON |
| Clean, responsive UI | One design system on web and phone |
| Strong input validation | Zod on screen, Pydantic on server, rules in the database |
| Good navigation | Separate menu for each role |
| Proper Git use | Commits and reviews from all four members |
| Backend APIs, data model, local database | FastAPI docs and local PostgreSQL |
| Offline plan | Operator app works in flight mode |

Odoo has not published scoring weights. Ask the organisers if there is a score sheet.

---

## 15. Tests

Run on 27 December 2026: **144 backend tests and 117 browser tests, all passing.** The Android app was also used by hand on a virtual Android 16 phone, including a whole job in flight mode.

| Promise | Proved in |
|---|---|
| Two people book the same tractor at the same second: exactly one succeeds | `backend/tests/test_api.py` |
| A drill job fails completely if only the operator is busy | `test_api.py` |
| Nobody is moved more than 1 hour past their fair slot | `test_scheduler.py` |
| A later ticket never delays an earlier one | `test_scheduler.py` |
| Bill examples from section 9 give the exact amounts | `test_rules.py` |
| The same offline action sent twice creates one record | `test_api.py`, `web/e2e/operator.spec.ts` |
| An operator can't open the owner's pages, even by typing the address | `test_api.py`, `web/e2e/farmer.spec.ts` |
| Khata adds up, and PostgreSQL refuses to edit it | `test_api.py` |
| **Every API address gives a good answer at least once** | `test_zz_every_endpoint.py` |
| An online payment is counted once, and a false payment message is refused | `test_online.py`, `web/e2e/pay.spec.ts` |
| Slots, cancel messages, new machines, logins and an empty new business | `test_growing.py`, `web/e2e/growing.spec.ts` |
| Data is saved before the answer is sent | `test_api.py` |
| An incoming WhatsApp message becomes one request | `test_online.py` |
| A Hindi voice note becomes the right words, and a false link is refused | `test_voice_and_calls.py`, `web/e2e/voice.spec.ts` |
| A farmer who rings again within 30 minutes still makes one request | `test_voice_and_calls.py` |
| No English word is left on any Hindi page | `web/e2e/hindi.spec.ts` |
| Wrong meter readings, zero area and past dates are refused | `test_api.py` |
| Every page, light and dark, laptop and phone: no errors, no overflow, accessible | `web/e2e/pages.spec.ts` |

---

## 16. Demo script (5 minutes)

| Time | Show | Say |
|---|---|---|
| 0:00 | Photo of a diary and khata | "Dharti serves 1,200 farmers from a diary only one person can read." |
| 0:30 | Record a Hindi voice note; it becomes a booking and a Hindi confirmation | "No request is lost, and no farmer repeats himself." |
| 1:10 | Rain page: this month, then 12 months, then the June replay | "This is Indore's real rain, for any month you ask." |
| 1:50 | Schedule: plan the waiting bookings; public queue opens | "Same day, never more than 1 hour past your fair slot." |
| 2:20 | **Invite a judge to double book a tractor** | "It's not our code saying no. It's the database." |
| 2:50 | Phone in flight mode: meter, photo, farmer signs | "There's no network in the field, and it still works." |
| 3:30 | Back online: bill and khata appear | "The bill comes from the record, so there is nothing to argue about." |
| 3:50 | Tap Breakdown; jobs move, messages go out | "One tap replaces an hour of phone calls." |
| 4:20 | Owner dashboard | "Which machine earned, which sat idle, who owes us." |
| 4:45 | Closing line | "From the first call to the last payment, in one place." |

### Questions judges may ask

Fifty questions with answers are in [the judge guide](docs/Dharti_OS_Judge_Guide.pdf).

---

## 17. Setup

See [README.md](README.md). In short:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

- The site opens at `http://127.0.0.1:8000`, and the API page at `/docs`.
- On this laptop PostgreSQL 18.7 and PostGIS 3.7 are in `%USERPROFILE%\.dharti`, on port 5544. They are outside OneDrive on purpose.
- Another laptop can use `docker compose up -d` for the database.
- Settings go in `backend/.env`. An example is in `backend/.env.example`.

**Sample data:** 40 villages, 1,200 made-up farmers, all machines, 10 operators, about 880 bookings and their bills.

**On a phone:** run `start.ps1 -Share`, scan the QR code at `/phone`, and install the Android app. Offline work and GPS run inside the app, so plain Wi-Fi is enough.

---

## 18. How this wins

1. **Finish the full flow.** A complete simple flow beats ten half-built features.
2. **Use Dharti's own story.** Name the demo farmers and scenes after the problem statement.
3. **Prove your claims live:** double booking, flight mode, breakdown.
4. **Be honest** about simulated parts. Judges trust teams that say what is not done.
5. **Everyone speaks,** and everyone can explain their own code.

No plan can guarantee a win, but this one covers every line of the problem statement and gives judges four things to remember.

### Before you go on stage

- [ ] Both laptops start the project with `start.ps1`
- [ ] Clean sample data is loaded with `setup.ps1 -Fresh` (dates move to today by themselves)
- [ ] The phone is connected and the operator app opens
- [ ] The backup video plays
- [ ] Every member can explain their own files
- [ ] Ask the organisers about the score sheet and demo length

---

## Sources

- [Odoo x FLUX Lucknow Hackathon '26](https://hackathon.odoo.com/event/odoo-x-flux-lucknow-hackathon-26-36/register)
- [Economic Survey: machinery hiring centres](https://www.indiabudget.gov.in/economicsurvey/doc/eschapter/echap06.pdf)
- [GST exemption list, entry 54](https://gstcouncil.gov.in/sites/default/files/2024-02/12-exemption_cgst-01.04.2019-revised.pdf)
- [MP stubble-burning penalty](https://theprint.in/india/mp-farmers-involved-in-stubble-burning-to-lose-kisan-samman-nidhi-aid/2609318)
- Bigha sizes: [0.275 acre](https://en.wikipedia.com/wiki/Bigha), [0.4 acre](https://indialandconverter.in/madhya-pradesh/indore/convert-bigha-to-acre)
- [Open-Meteo history API](https://open-meteo.com/en/docs/historical-weather-api), [OpenFreeMap](https://openfreemap.org)
- [WhatsApp Cloud API: get started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started)
- [PostGIS Docker images](https://github.com/postgis/docker-postgis)
