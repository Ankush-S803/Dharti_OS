<div align="center">

# Dharti OS

**Farm machine rental, from the first call to the last payment.**

Built for the **Agri Equipment Rental Management System** problem at the Odoo x FLUX Lucknow Hackathon '26

![React](https://img.shields.io/badge/React-19-1F5C3A?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-1F5C3A?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.13-1F5C3A?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18%20%2B%20PostGIS-1F5C3A?logo=postgresql&logoColor=white)
![Android](https://img.shields.io/badge/Android-app%20included-1F5C3A?logo=android&logoColor=white)

### [▶ Watch the demo video](https://drive.google.com/file/d/1LRqVcz24olEvQ4L4ejZSwzoweL5Qe4GE/view?usp=drive_link)

<a href="https://drive.google.com/file/d/1LRqVcz24olEvQ4L4ejZSwzoweL5Qe4GE/view?usp=drive_link"><img src="docs/images/demo-video.jpg" alt="Watch the Dharti OS demo video" width="820"></a>

</div>

## Contents

- [The problem](#the-problem)
- [Our solution](#our-solution)
- [Screens](#screens)
- [Features by role](#features-by-role)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Run it](#run-it)
- [Demo accounts](#demo-accounts)
- [Android app](#android-app)
- [Machine learning](#machine-learning)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Connect real services](#connect-real-services-optional)
- [Put it on the internet](#put-it-on-the-internet)
- [What is real and what is sample](#what-is-real-and-what-is-sample)
- [Team](#team)
- [Credits](#credits)

## The problem

Farm machine rental still runs on phone calls, a diary and a khata. In sowing week everyone wants the same tractor on the same day. Then:

- one machine gets promised to two farmers
- nobody knows whose turn is next, or why
- working hours, diesel and repairs are written on paper, or not at all
- bills are late, and payments are forgotten

## Our solution

Dharti OS puts the whole rental business in one place, for the owner, the office, the operators, the mechanic and the farmers.

**Request → fair queue → schedule → field record → farmer signs → bill → khata → owner dashboard**

What makes it different:

1. **The database itself refuses a double booking.** It is a PostgreSQL rule, not only a check in our code.
2. **A fair queue everyone can see.** Only the owner can change it, and the reason is public.
3. **One click plans all waiting jobs** in a fair order, with less driving.
4. **Rain chances for any month ahead**, and a sowing rush warning, learned from real Indore rain since 1940.
5. **One tap on "Breakdown"** alerts the mechanic, frees the jobs and tells the farmers.
6. **The operator app works with no signal** and never sends anything twice.
7. **Hindi voice notes become words on your own computer.** No recording goes to any outside service.
8. **Every screen, form and bill is in Hindi and English.**

## Screens

| Owner dashboard | Schedule |
|---|---|
| ![Owner dashboard with income, costs and what needs attention](docs/images/dashboard.jpg) | ![Schedule with every machine, job and driving time](docs/images/schedule.jpg) |
| **Day routes on the map** | **Farmer signs in the field** |
| ![Map with each tractor's route for the day](docs/images/map.jpg) | ![The farmer checks the amount and signs](docs/images/farmer-signs.jpg) |
| **Rain for the months ahead** | **Bill that explains its amount** |
| ![Chance of rain for the coming months](docs/images/rain.jpg) | ![Bill with a QR code and the reason for the amount](docs/images/bill.jpg) |

## Features by role

| Role | What they can do |
|---|---|
| **Farmer** | Create an account, add fields, book a machine for a date and time of day, see the queue, bills and khata, pay online |
| **Office** | Turn calls, voice notes and Hinglish messages into bookings, plan the schedule, see routes and dues on a map, rent out small tools, send bills and reminders |
| **Operator** | See the day's jobs, record start, stops, diesel and meter, take a photo and the farmer's signature, all without signal |
| **Mechanic** | See breakdowns, service meters and spare parts, record repairs and services |
| **Owner** | All office and workshop screens, plus income and cost of each machine, loans and subsidy, team, business rules and **Who did what** |

Also included: missed calls that become requests by themselves, rain stop for a whole day, leave and repair blocks, new kinds of machines without any code, and dark mode.

## How it works

```mermaid
flowchart LR
    W["Website<br/>React + TypeScript"] --> A
    P["Android app<br/>Capacitor"] --> A
    A["API<br/>FastAPI"] --> D[("PostgreSQL 18<br/>+ PostGIS")]
    A --> S["Scheduler<br/>fair queue + OR-Tools"]
    A --> M["Rain and message models<br/>LightGBM + scikit-learn"]
    A --> V["Hindi voice to words<br/>Vosk, offline"]
    D -- "live updates" --> A
    A -.-> X["Optional<br/>WhatsApp, Razorpay"]
```

**How "Plan waiting" makes the schedule**

1. **Fair queue:** jobs go in ticket order. Each gets the earliest time when every machine and person it needs is free.
2. **Less driving:** Google OR-Tools reorders jobs of the same type inside a day. A farmer's job stays on the same day and never starts more than 60 minutes after its fair time.
3. **Check:** separate code tests the plan again. If anything is wrong, the simple fair plan is used.
4. **Approve:** nothing is saved, and no farmer is told, until the office accepts the plan.
5. **Lock:** the `no_double_booking` rule in PostgreSQL blocks two jobs on one machine at the same time.

## Tech stack

| Part | Used |
|---|---|
| Website | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Router and Query, Recharts, MapLibre |
| Android app | Capacitor, with offline storage in Dexie (IndexedDB) |
| API | Python 3.13, FastAPI, SQLAlchemy 2, Pydantic, Alembic |
| Database | PostgreSQL 18 with PostGIS, 38 tables |
| Scheduling | Google OR-Tools (CP-SAT) |
| Machine learning | LightGBM, scikit-learn |
| Voice | Vosk, small Hindi model, runs offline |
| Security | Argon2 password hashing, a separate role for each kind of user, a record of who did what |
| Tests | pytest, Playwright, axe accessibility checks |
| Hosting | Docker, Render blueprint |

## Run it

You need Windows, [Python 3.13](https://www.python.org/downloads/), [Node 22](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/).

**1. Get the code**

```powershell
git clone https://github.com/Ankush-S803/Dharti_OS.git
cd Dharti_OS
```

**2. Start the database** (PostgreSQL 18 with PostGIS, on port 5544)

```powershell
docker compose up -d
```

**3. Set up, first time only.** This installs the packages, gets the 42 MB Hindi speech model, makes the tables, adds sample data and builds the website.

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

**4. Start the site**

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

| Page | Address |
|---|---|
| Website | http://127.0.0.1:8000 |
| Get the phone app | http://127.0.0.1:8000/phone |
| API list | http://127.0.0.1:8000/docs |

<details>
<summary><b>Without Docker</b></summary>

Unpack the PostgreSQL 18 and PostGIS zip files into `%USERPROFILE%\.dharti\pgsql`, and create a database `dharti` owned by a user `dharti`. `start.ps1` starts that copy by itself.

</details>

<details>
<summary><b>Start your own business with no sample data</b></summary>

Set `OWNER_NAME`, `OWNER_PHONE` and `OWNER_PASSWORD` in `backend/.env`, then run `setup.ps1 -Empty` instead of `setup.ps1`. You get your own owner account, the usual rates and an empty list of machines.

Before real use, never keep the sample data or its password, use HTTPS with `COOKIE_SECURE=true`, and give the database a password.

</details>

<details>
<summary><b>Start again with clean sample data</b></summary>

Stop the site and run `setup.ps1 -Fresh`. **This deletes everything in the database first.** You rarely need it, because the sample jobs move to today by themselves each day.

</details>

## Demo accounts

The quickest way is to press a name under **Demo login** at the bottom of the sign-in page. These buttons show only when the site has sample data.

You can also type the login ID or the mobile number. The password is `SEED_PASSWORD` in [backend/.env.example](backend/.env.example).

| Role | Login ID | Mobile number | Opens |
|---|---|---|---|
| Owner | `OWN001` | 6100000001 | Everything |
| Office | `OFF002` | 6100000002 | Requests, bookings, schedule, bills |
| Operator | `OPR003` | 6100000003 | Own jobs |
| Mechanic | `MEC004` | 6100000004 | Workshop |
| Farmer | `FRM005` | 6000000001 | Own bookings, bills and khata |

## Android app

The ready app is [download/Dharti.apk](download/Dharti.apk). One app works for every role.

1. Start the site for your Wi-Fi: `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Share`. If Windows asks about the firewall, allow private networks.
2. On a phone on the same Wi-Fi, scan the QR code at http://127.0.0.1:8000/phone
3. Download the app and open the file, then press **Open the app** on that page. It fills in the office address.

**Missed calls:** sign in as Office on the phone farmers ring, open **Requests** and press **Turn on**. Every call nobody picks up becomes a request, also when the app is closed.

**iPhone:** no app file is needed. Open the site in Safari, press Share and choose **Add to Home Screen**.

<details>
<summary><b>Build the app again</b></summary>

Needs Java 21 or newer and the Android SDK. Add `-Store` to also make the file Google Play asks for.

```powershell
powershell -ExecutionPolicy Bypass -File .\build-app.ps1
```

Google Play allows the call log permission only for some kinds of apps, so ask Google first or take out `READ_CALL_LOG` before sending it there.

The signing key is made once in `%USERPROFILE%\.dharti\android`. Keep a copy safe: without it, installed apps can't be updated.

</details>

## Machine learning

Every score is on data the models never saw in training, next to the score of a simple guess.

| Model | What it does | Score | Simple guess |
|---|---|---|---|
| Message reader | Finds the machine a farmer asks for, in Hinglish | **99.2%** right on 120 hand-written messages | 16.7% |
| Rain in any month | Will it rain in a given week? | **80.9%** right on 960 weeks, 2006 to 2025 | 54.1% |
| Sowing rush alert | Will sowing rain come within 7 days? | **89.3%** right over 21 seasons | 74.7% |
| Sowing date | When will 100 mm of rain be reached? | **3.9 days** off on average | 4.4 days |

The rush alert catches 67% of the real rushes, with 3% false alarms. All scores are in [report.json](backend/app/ml/artifacts/report.json).

<details>
<summary><b>Train the models again</b></summary>

```powershell
cd backend; & "$env:USERPROFILE\.dharti\venv\Scripts\python.exe" -m app.ml.train
```

</details>

## Tests

**144 backend tests** and **117 browser tests**. They use their own databases, so your data is safe. The browser tests need Microsoft Edge.

```powershell
cd backend; & "$env:USERPROFILE\.dharti\venv\Scripts\python.exe" -m pytest
```

```powershell
cd web; npx playwright test
```

## Project structure

```text
Dharti_OS
├── backend
│   ├── app
│   │   ├── routers        API addresses
│   │   ├── services       The rules: scheduler, billing, messages, rain, voice
│   │   ├── ml             Model training, data and scores
│   │   └── models.py      All 38 database tables
│   ├── migrations         Database changes, step by step
│   └── tests              Backend tests
├── web
│   ├── src
│   │   ├── pages          Home, sign in, sign up, public queue, bill, payment
│   │   ├── office         Office and owner screens
│   │   ├── operator       Operator app, works offline
│   │   ├── farmer         The farmer's own pages
│   │   ├── ui, lib        Shared buttons, charts, map, theme, language
│   ├── android            Android app project
│   └── e2e                Browser tests
├── docs                   Judge guide and pictures
├── download               Ready Android app
├── setup.ps1, start.ps1   Set up and start
└── docker-compose.yml, Dockerfile, render.yaml
```

More to read: [full project plan](DHARTI_MASTER_PLAN.md) and [judge guide (PDF)](docs/Dharti_OS_Judge_Guide.pdf).

## Connect real services (optional)

Everything works without these. Put the keys in `backend/.env`. The names are in [backend/.env.example](backend/.env.example).

| Service | What it adds | Without it |
|---|---|---|
| Razorpay | Real online payment | Farmers pay by UPI QR code, or in cash at the office |
| `UPI_ID` | A UPI QR code on each bill | The code is hidden |
| WhatsApp Cloud API | Real messages out, and farmers' messages and voice notes in | Messages are saved, and staff read them under **Messages** |
| Exotel or Twilio, with `CALL_SECRET` | Missed calls and recorded messages on a business number | The Android app on the office phone |

The owner can see what is on under **Team and settings, Connections**. WhatsApp and the call service need the site to be at a public https address. Razorpay payments also work on a laptop.

## Put it on the internet

- **Any computer with Docker:** run `docker compose --profile site up --build`, then open http://localhost:8000
- **Render:** choose New, Blueprint and this repository. [render.yaml](render.yaml) makes the site and its database. Both are paid plans.

The server's start is tested, but the Docker image itself has not been built yet, because our laptop has no Docker.

## What is real and what is sample

- **Real:** the rain data, the village places, the scheduling, the billing and the models.
- **Sample:** farmers, phone numbers and past jobs are made up.
- **Messages** are only saved, unless you add WhatsApp keys and list the allowed numbers.
- **Online payment** needs Razorpay keys. For testing, `PRACTICE_PAYMENT=true` shows a page where no money moves.
- **Sign-up** is open only for mobile numbers that are not in the system yet. For a farmer you already have, the office makes the login.

## Team

| Member | Work |
|---|---|
| [Ankush](https://github.com/Ankush-S803) | Backend: API, scheduler, billing, messages |
| [Devaansh Sharma](https://github.com/dev-1067) | Database, machine learning, hosting, documents |
| [Nitin](https://github.com/nitinrsingh1818nrs) | Website, Android app, browser tests |

## Credits

- Rain data: [Open-Meteo](https://open-meteo.com)
- Maps: [OpenFreeMap](https://openfreemap.org), OpenMapTiles, OpenStreetMap contributors
- Speech model: [Vosk](https://alphacephei.com/vosk/models) small Hindi, Apache 2.0
- Test recording: [FLEURS](https://huggingface.co/datasets/google/fleurs) by Google, CC BY 4.0
