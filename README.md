# Dharti OS

Farm machine rental, from the first call to the last payment. Built for the **Agri Equipment Rental Management System** problem at the Odoo x FLUX Lucknow Hackathon '26.

**Request → fair queue → schedule → field record → farmer signs → bill → khata → owner dashboard**

## What makes it different

1. **The database itself refuses a double booking.** Not our code: a PostgreSQL rule.
2. **A fair queue everyone can see.** Only the owner can change it, and the reason is public.
3. **Rain chances for any month ahead**, and a sowing rush warning, from 87 years of real Indore rain.
4. **One tap on "Breakdown"** alerts the mechanic, frees the jobs and tells the farmers.
5. **The operator app works with no signal** and never sends anything twice.
6. **One Android app for everyone:** farmer, operator, mechanic, office and owner.
7. **Farmers can pay online**, and the khata changes only after the payment service confirms it.
8. **Hindi voice notes become words on this computer.** No recording goes to any outside service.
9. **Missed calls come in by themselves** from the office phone.
10. **Every screen, form and bill is in Hindi and English.**
11. **It grows with the business.** Add more tractors, drills or a completely new kind of machine, and farmers can book it at once.
12. **Farmers choose the date and the time of day**, and see how many machines are still free.

## Run it

Needs Windows, Python 3.13 and Node 22.

**1. Database.** PostgreSQL 18 with PostGIS on port 5544. The easiest way is Docker Desktop:

```powershell
docker compose up -d
```

Without Docker, unpack the PostgreSQL 18 and PostGIS zip files into `%USERPROFILE%\.dharti\pgsql`, and create a database `dharti` owned by a user `dharti`. `start.ps1` starts that copy by itself.

**2. First time only** (installs packages, gets the 42 MB Hindi speech model, makes the tables, adds sample data, builds the web app):

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

**3. Start:**

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

Open http://127.0.0.1:8000 and press **Sign in**. The API list is at http://127.0.0.1:8000/docs.

**Accounts in the sample data.** The quickest way: press a name under **Demo login** at the bottom of the sign-in page. These buttons show only when the site has sample data, never in a real business. Or sign in with the login ID or the mobile number. The password is `SEED_PASSWORD` in `backend/.env.example`.

| Person | Login ID | Mobile number | Opens |
|---|---|---|---|
| Owner | OWN001 | 6100000001 | Everything |
| Office | OFF002 | 6100000002 | Requests, bookings, schedule, bills |
| Operator | OPR003 | 6100000003 | Own jobs, works with no signal |
| Mechanic | MEC004 | 6100000004 | Workshop |
| Farmer | FRM005 | 6000000001 | Own bookings, bills and khata |

Everyone can change their password with the key button at the top. The owner adds new people in **Team and settings**.

**To start your own business with no sample data**, set `OWNER_NAME`, `OWNER_PHONE` and `OWNER_PASSWORD` in `backend/.env`, then run `setup.ps1 -Empty` instead. You get your own owner account, the usual rates and an empty list of machines.

The sample jobs move to today by themselves each day, so they never look old. To start again with clean sample data, stop the site and run `setup.ps1 -Fresh`. **This deletes everything in the database first.**

## Android app

The ready app is [download/Dharti.apk](download/Dharti.apk). To put it on a phone:

1. Start the site for your Wi-Fi: `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Share`. If Windows asks about the firewall, allow private networks.
2. On the phone, use the same Wi-Fi and scan the QR code at http://127.0.0.1:8000/phone
3. Download the app and open the file, then press **Open the app** on that page. It fills in the office address.

**Missed calls:** sign in as Office on the phone farmers ring, open **Requests** and press **Turn on**. Every call nobody picks up becomes a request, also when the app is closed. Only missed calls are sent, and only from that moment on.

**iPhone:** no app file is needed. Open the site in Safari, press Share and choose **Add to Home Screen**. The steps are on the `/phone` page.

To build it again (needs Java 21 or newer and the Android SDK). Add `-Store` to also make the file Google Play asks for:

```powershell
powershell -ExecutionPolicy Bypass -File .\build-app.ps1
```

Google Play allows the call log permission only for some kinds of apps, so ask Google first or take out `READ_CALL_LOG` before sending it there.

The signing key is made once in `%USERPROFILE%\.dharti\android`. Keep a copy safe: without it, installed apps can't be updated.

## Connect real services (optional)

Everything works without these. Put the keys in `backend/.env`, and see `backend/.env.example`.

| Service | What it adds | Without it |
|---|---|---|
| Razorpay keys | Real online payment | Farmers pay with the UPI QR code, or in cash at the office |
| `UPI_ID` | A UPI QR code on each bill | Hidden |
| WhatsApp Cloud API | Real messages out, and farmers' messages and voice notes into the Requests inbox | Messages are saved, and staff read them under **Messages** |
| `CALL_SECRET` with Exotel or Twilio | Missed calls and recorded messages on a business number | The Android app on the office phone |

The owner can see what is on under **Team and settings, Connections**. WhatsApp, the call service and Razorpay can call the site only at a public https address. On a laptop, Razorpay payments still work, because the site asks Razorpay itself.

## Put it on the internet

- **Any computer with Docker:** `docker compose --profile site up --build`, then open http://localhost:8000
- **Render:** choose New, Blueprint and this repository. `render.yaml` makes the site and its database in Singapore. Both are paid plans. Render asks for the owner's name, mobile number and password. The site then starts empty with that one account.

These files are checked against Render's own format and our server's start is tested, but the image has not been built yet, because the laptop we built on has no Docker.

## Folders

| Folder | What is inside |
|---|---|
| `web/src/pages` | Landing page, sign in, sign up, public queue, public bill, online payment, get the app |
| `web/src/office` | Office and owner screens |
| `web/src/operator` | Operator app, works offline |
| `web/src/farmer` | Farmer's own page |
| `web/android` | The Android app project |
| `web/src/ui`, `web/src/lib` | Shared buttons, charts, map, theme, language, login state |
| `backend/app/routers` | API addresses |
| `backend/app/services` | The rules: scheduler, billing, messages, rain |
| `backend/app/ml` | Model training, data and scores |
| `backend/app/models.py` | All 38 database tables |
| `backend/tests`, `web/e2e` | Tests |
| `docs` | Judge preparation guide |

The full plan is in [DHARTI_MASTER_PLAN.md](DHARTI_MASTER_PLAN.md).

## Tests

```powershell
cd backend; & "$env:USERPROFILE\.dharti\venv\Scripts\python.exe" -m pytest
```

```powershell
cd web; npx playwright test
```

144 backend tests and 117 browser tests. The browser tests need Microsoft Edge. Both use their own databases, so your data is safe.

## Train the models again

```powershell
cd backend; & "$env:USERPROFILE\.dharti\venv\Scripts\python.exe" -m app.ml.train
```

## What is real, and what needs your own accounts

- In the sample data, farmers, phone numbers and past jobs are made up. Rain data is real.
- Messages are only saved, unless you add WhatsApp keys and list the allowed numbers in `backend/.env`.
- Without WhatsApp, no code can be sent to a new farmer's phone. So sign-up is open only for numbers that are not in the system yet. For a farmer you already have, the office makes the login on the farmer's page.
- Online payment needs Razorpay keys. For testing, `PRACTICE_PAYMENT=true` shows a page where no money moves.
- A call that staff pick up is typed in by staff. Missed calls and voice notes come in by themselves. Payments through the UPI QR code are marked as received by staff.

Before real use: start with an empty business (never the sample data or its password), use HTTPS with `COOKIE_SECURE=true`, and give the database a password.

Speech model: [Vosk](https://alphacephei.com/vosk/models) small Hindi, Apache 2.0. Test recording: [FLEURS](https://huggingface.co/datasets/google/fleurs) by Google, CC BY 4.0. Rain data: [Open-Meteo](https://open-meteo.com). Maps: [OpenFreeMap](https://openfreemap.org), OpenMapTiles, OpenStreetMap contributors.
