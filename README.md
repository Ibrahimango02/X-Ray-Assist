# X-RayAssist: AI-Assisted Chest X-Ray Analysis

**McMaster University · Software Engineering Capstone 2023–2024 · Team 17, MedTech Visionaries**

X-RayAssist is a full-stack web application that helps clinicians review chest X-rays (CXR). A clinician selects a patient, and the system pulls that patient's DICOM studies from cloud storage and runs a deep-learning classifier on them. It then returns:

- **Risk scores** for four thoracic conditions: Atelectasis, Pneumonia, Cardiomegaly and Pleural Effusion.
- **Attention heatmaps** that show which regions of the image drove each prediction.
- **A short written summary** that ranks findings by risk.

The goal is to shorten time-to-read and help prioritize cases. The system supports a radiologist's judgment; it does not replace it.

![X-ray Study page](https://github.com/tusharagg1/chest-x-ray-ai/assets/28398500/4dfa8f24-8156-48d7-a89d-a3d5e6682a64)

---

## Table of contents

- [Key features](#key-features)
- [System architecture](#system-architecture)
- [How the AI pipeline works](#how-the-ai-pipeline-works)
- [Model and performance](#model-and-performance)
- [Tech stack](#tech-stack)
- [Repository structure](#repository-structure)
- [Getting started](#getting-started)
- [API reference](#api-reference)
- [Testing and CI](#testing-and-ci)
- [Engineering process and documentation](#engineering-process-and-documentation)
- [Limitations and future work](#limitations-and-future-work)
- [Team](#team)
- [My role: Ibrahim Issa](#my-role-ibrahim-issa)
- [Acknowledgements](#acknowledgements)
- [License](#license)

---

## Key features

- **Secure clinician accounts.** Users sign up and log in with Firebase Authentication. Profiles are stored in the Firebase Realtime Database behind access rules that require a signed-in user.
- **Patient management.** Clinicians can browse recent patients and search patient records (MRN, date of birth, referring physician, last visit) in sortable tables.
- **Native DICOM support.** Studies are read directly from DICOM files with `pydicom`. Contrast is improved with percentile-based linear stretching, which ignores outlier pixels.
- **Multi-label disease prediction.** Each image is scored for four conditions. When a patient has several views, the scores are averaged.
- **Explainability heatmaps.** For each disease, a gradient-based saliency map is smoothed and overlaid on the X-ray, so the clinician can see where the model is "looking".
- **Automated report summary.** Findings are grouped into high, moderate, low and negligible risk, and the highest-risk condition is flagged for follow-up.
- **Demo mode.** The model server can return a stored sample response, so the interface can be demonstrated without a GPU or patient data.

---

## System architecture

The system follows a Model–View–Controller design with three independently deployable parts:

```mermaid
flowchart LR
    subgraph Browser["Web client (Next.js 13 + React + TypeScript)"]
        UI[Login / Sign Up<br/>Main / Patient Search<br/>X-Ray Study]
        DBLib[Firebase data layer<br/>backend.js]
    end

    subgraph Firebase["Firebase (Google Cloud)"]
        Auth[(Authentication)]
        RTDB[(Realtime Database<br/>users · patientsData · activePatient)]
        Storage[(Cloud Storage<br/>patient DICOM studies)]
    end

    subgraph ML["Diagnosis service (Python / Flask)"]
        API["POST /get-diagnosis"]
        Pipe[DICOM preprocessing → DenseNet-121<br/>→ saliency heatmaps → report]
    end

    UI --> DBLib
    DBLib --> Auth
    DBLib --> RTDB
    UI -- "JSON: patient_dir" --> API
    API --> Pipe
    Pipe -- "Admin SDK" --> Storage
    API -- "predictions, heatmaps,<br/>images, report" --> UI
```

| Layer | Responsibility | Location |
|---|---|---|
| **View** | Login, sign-up, patient list and search, X-ray study results | `src/frontend/src/app/` |
| **Model (data)** | Login, user and patient records, active-patient state | `src/backend/database/` |
| **Model (AI)** | DICOM ingestion, inference, explainability, reporting | `src/backend/detection-processor/PredictionModel/` |
| **Controller** | HTTP endpoint and Firebase Storage access | `src/backend/detection-processor/endpoint.py`, `fbinterface.py` |

**End-to-end flow**

1. The clinician signs in. Firebase Authentication verifies them, and their profile is loaded from `users/{uid}`.
2. The **Main** or **Patient Search** page lists records from `patientsData/`. The clinician ticks a patient and clicks **X-ray Study**.
3. The selected patient is saved to `activePatient`, and the **X-Ray Study** page opens.
4. The page sends `{ "patient_dir": "patient data/p008" }` to the Flask service.
5. The service downloads the patient's `.dcm` files from Cloud Storage, runs the AI pipeline, and returns JSON.
6. The page shows risk percentages, original images, heatmaps, the summary report and the processing time.

---

## How the AI pipeline works

`PredictionModel/diagnosis.py → get_resp()` runs five steps for each patient:

| Step | Module | What it does |
|---|---|---|
| 1. Ingest | `fbinterface.getdcmfiles` | Lists and downloads the patient's DICOM files from Cloud Storage into memory |
| 2. Preprocess | `convertDcm.getimgdata` | Reads the pixel data. Clips the 1st–99th intensity percentiles to 0–255, replacing outlier minimum and maximum pixels with the median first |
| 3. Predict | `runPredModel.scanallxrays` | Normalizes the image, centre-crops it, and runs a DenseNet-121 classifier. Picks out the four target conditions by name from the model's 18 outputs, then averages across the patient's images |
| 4. Explain | `heatmaps.genheatmap` | For each condition, computes the gradient of its output with respect to the input pixels. Squares it, applies a Gaussian blur (σ = 5) and overlays it on the resized 224×224 image in a 2×2 panel |
| 5. Report | `reportsummary.genreport` | Groups each condition as high (> 0.75), moderate (> 0.40), low (> 0.05) or negligible, and names the top-priority finding |

The response contains `predictions`, `heatmaps` (base64 PNG), `xrayimgs` (base64 JPEG), `report` and `success`.

---

## Model and performance

The classifier is the pretrained **TorchXRayVision `densenet121-res224-all`** model (Cohen et al., 2022). It is a DenseNet-121 (about 7 million parameters), trained jointly on several large public CXR datasets: NIH ChestX-ray14, CheXpert, MIMIC-CXR, PadChest and others. Using a model trained across many sources makes it more robust to differences between hospitals and scanners than a model trained on a single dataset. The project builds the clinical workflow, preprocessing, explainability and reporting around this model.

**Published AUROC for the four target conditions** (TorchXRayVision benchmarks, July 2023 results):

| Condition | NIH | PadChest | CheXpert | MIMIC-CXR | VinBrain | Mean | Project target |
|---|---|---|---|---|---|---|---|
| Atelectasis | 0.76 | 0.77 | 0.91 | 0.88 | 0.67 | **0.80** | 0.80 |
| Pneumonia | 0.71 | 0.82 | 0.84 | 0.82 | 0.86 (RSNA) | **0.81** | 0.80 |
| Cardiomegaly | 0.88 | 0.93 | 0.91 | 0.88 | 0.90 | **0.90** | 0.85 |
| Pleural Effusion | 0.85 | 0.95 | 0.94 | 0.92 | 0.87 | **0.91** | 0.90 |
| **Mean** | | | | | | **0.85** | 0.84 |

These figures are the upstream benchmarks for the pretrained model. This project has not re-evaluated the model independently on a held-out dataset; see [Limitations](#limitations-and-future-work).

---

## Tech stack

| Area | Technologies |
|---|---|
| Frontend | Next.js 13 (App Router), React 18, TypeScript, Tailwind CSS, TanStack Table |
| Backend data layer | Firebase Authentication, Firebase Realtime Database, Firebase Cloud Storage (JavaScript SDK v10) |
| AI service | Python 3.10–3.11, Flask, Flask-CORS, PyTorch 2.1, TorchXRayVision 1.2, torchvision, pydicom, scikit-image, NumPy, Matplotlib, Pillow, Firebase Admin SDK |
| Quality | Jest, ESLint, Prettier, TypeScript strict type checking, Husky and commitlint (Conventional Commits) |
| CI/CD | GitHub Actions (lint, type check, formatting, tests, labeling, issue-to-branch automation, release-please) |
| Documentation | LaTeX (requirements, design, hazard analysis, V&V) |

---

## Repository structure

```
├── docs/                         Engineering documentation (LaTeX + PDF)
│   ├── ProblemStatementAndGoals/
│   ├── DevelopmentPlan/
│   ├── SRS/                      Software Requirements Specification
│   ├── HazardAnalysis/           FMEA, safety and security requirements
│   ├── Design/                   System design, module guide (MG), module interfaces (MIS)
│   ├── VnVPlan/  VnVReport/      Verification and validation
│   ├── Presentations/            EXPO poster and video, final presentation
│   └── Reflection/  projMngmnt/
├── refs/                         Reference literature (BibTeX)
├── src/
│   ├── frontend/                 Next.js web application
│   │   └── src/app/
│   │       ├── page.tsx          Login
│   │       ├── SignUp/           Account creation
│   │       ├── Main/             Recent patients dashboard
│   │       ├── PatientSearch/    Patient search
│   │       ├── X-RayStudy/       Study results and diagnosis request
│   │       └── components/       Tables, carousel, loading indicator
│   └── backend/
│       ├── database/             Firebase auth and data layer + Jest tests
│       └── detection-processor/  Flask diagnosis service
│           ├── endpoint.py       REST endpoint
│           ├── fbinterface.py    Cloud Storage access
│           └── PredictionModel/  Preprocessing, inference, heatmaps, report
└── .github/workflows/            CI pipelines
```

---

## Getting started

### Prerequisites

- Node.js 18 (see `src/frontend/.nvmrc`) and Yarn
- Python 3.10 or 3.11 (PyTorch 2.1.1 has no packages for 3.12 or later)
- The Firebase CLI (`npm install -g firebase-tools`)
- A Firebase project with Authentication (email/password), the Realtime Database and Cloud Storage enabled

### 1. Firebase

The code is configured for the original team's Firebase project (`chest-x-ray-ai-f0b4a`). To run your own copy, point it at your own project:

1. Put your Firebase web configuration in `src/backend/database/backend-config.js`.
2. Set your storage bucket in `initapp()` in `src/backend/detection-processor/fbinterface.py`.
3. Select your project and deploy the database rules:
   ```bash
   cd src/backend
   firebase login
   firebase use --add          # choose your project
   firebase deploy --only database
   ```
4. Add patient records. The app has no page for creating patients, so add them in the Firebase console under `patientsData/<id>`, with the fields `mrn`, `firstName`, `lastName`, `dob`, `gender`, `contact`, `refPhys` and `lastVisit`.
5. Upload each patient's DICOM files to Cloud Storage under `patient data/p###/`, where `###` is the patient's database ID padded to three digits (for example `patient data/p008/`).
6. Create a service-account key for the Admin SDK. Place it in `src/backend/detection-processor/` and set its filename in `fbinterface.py`. Never commit this key.

### 2. Diagnosis service

```bash
cd src/backend/detection-processor
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python endpoint.py          # serves http://localhost:5000
```

The model weights are downloaded and cached automatically the first time the service runs.

### 3. Web application

The web app imports the Firebase data layer from `src/backend/database`, which has its own packages:

```bash
cd src/backend/database && npm install
cd ../../frontend
yarn install
cp .env.example .env.local
yarn dev                    # serves http://localhost:3000
```

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_DIAGNOSIS_API_URL` | `http://localhost:5000` | Address of the diagnosis service |
| `NEXT_PUBLIC_USE_MOCK_DIAGNOSIS` | `false` | `true` returns the stored sample response instead of running the model, which is useful for UI demos |

---

## API reference

### `POST /get-diagnosis`

Request:

```json
{ "patient_dir": "patient data/p008" }
```

Response (`200 OK`):

```json
{
  "predictions": { "Atelectasis": 0.43, "Pneumonia": 0.49, "Cardiomegaly": 0.24, "Effusion": 0.33 },
  "report": "Highest priority: further investigation of Pneumonia recommended. ...",
  "heatmaps": ["<base64 PNG>", "..."],
  "xrayimgs": ["<base64 JPEG>", "..."],
  "success": true
}
```

| Status | Meaning |
|---|---|
| `400` | `patient_dir` missing |
| `404` | No files found for that patient |
| `500` | Processing error (the message is in `error`) |

Adding `mock` to the end of `patient_dir` returns the stored sample response.

---

## Testing and CI

- **Unit tests for the data layer.** Jest suites in `src/backend/database/` (`backend.test.js`, `database-ops.test.js`, `user-auth-mgmt.test.js`) cover account creation, sign-in and sign-out, deletion, and patient create/read/delete, run against a live Firebase project.
  ```bash
  cd src/backend/database && npm test
  ```
- **Frontend checks.**
  ```bash
  cd src/frontend && yarn lint:strict && yarn typecheck && yarn test
  ```
- **Continuous integration.** Every pull request runs ESLint, TypeScript type checking, Prettier and Jest in GitHub Actions. Labeling, issue-to-branch creation and release-please changelog generation are also automated.
- **Verification and validation.** System test cases covering functional requirements, usability, performance and security are specified in the [V&V Plan](docs/VnVPlan/VnVPlan.pdf), with results in the [V&V Report](docs/VnVReport/VnVReport.pdf).

---

## Engineering process and documentation

The project followed a documented, requirements-driven lifecycle with Scrum-style iterations, GitHub issue tracking, a pull request template, and Conventional Commits.

| Document | Description |
|---|---|
| [Problem Statement and Goals](docs/ProblemStatementAndGoals/ProblemStatement.pdf) | Problem, stakeholders, goals and stretch goals |
| [Development Plan](docs/DevelopmentPlan/DevelopmentPlan.pdf) | Team roles, workflow, technology and coding standards |
| [Software Requirements Specification](docs/SRS/SRS.pdf) | Functional and non-functional requirements, use cases, formal ML specification and AUROC targets |
| [Hazard Analysis](docs/HazardAnalysis/HazardAnalysis.pdf) | FMEA, and the safety and security requirements derived from it |
| [System Design](docs/Design/SystDesign/SystDes.pdf) | System decomposition and design decisions |
| [Module Guide](docs/Design/SoftArchitecture/MG.pdf) and [Module Interface Spec](docs/Design/SoftDetailedDes/MIS.pdf) | Module decomposition and interfaces |
| [V&V Plan](docs/VnVPlan/VnVPlan.pdf) and [V&V Report](docs/VnVReport/VnVReport.pdf) | Test strategy and results |
| [EXPO Poster](docs/Presentations/EXPO/EXPO%20Poster.pdf) and [Final Presentation](docs/Presentations/FinalPresentation/X-RayAssist.pptx) | Capstone EXPO materials |
| [Reflection](docs/Reflection/Reflection.pdf) | Team retrospective |

---

## Limitations and future work

- **Not a medical device.** X-RayAssist is a research and education prototype. It is not cleared for clinical diagnosis.
- **Independent evaluation.** The performance figures above come from the upstream model's benchmarks. The next step is to evaluate on a held-out, institution-specific test set and calibrate the risk thresholds against it.
- **Calibration.** The risk thresholds (0.75 / 0.40 / 0.05) are heuristic. Probability calibration (for example temperature scaling) would make the scores easier to interpret.
- **Scope.** The system covers four conditions. The underlying model supports 18, so coverage can be extended.
- **Performance.** Loading the model once when the service starts, and computing all saliency maps in a single pass, would cut latency.
- **Planned features.** DICOM upload from the browser, report generation with natural language processing (a stretch goal in the SRS), and comparing studies over time.

---

## Team

X-RayAssist was built by **Team 17, MedTech Visionaries**:

| Member | Primary responsibilities |
|---|---|
| **Ibrahim Issa** | Computer vision / AI, backend, results generation; co-Scrum Master; requirements and documentation quality |
| Allison Cook | Frontend and user interface |
| Mohaansh Pranjal | Backend and AI model |
| Nathaniel Hu | Database, authentication and frontend integration |
| Tushar Aggarwal | AI model, backend; project manager and GitHub administrator |

## My role: Ibrahim Issa

- **AI and computer vision.** Part of the AI model team (with Tushar Aggarwal and Mohaansh Pranjal), responsible for the `AIModel` controller and the `ChestXRayread` module: DICOM ingestion, preprocessing and inference.
- **Results generation.** Owned the design of the `ResultsGen` module, which turns model outputs into risk-tiered findings and the summary report shown to clinicians.
- **Requirements engineering.** Wrote the functional requirements in the SRS. Revised and finalized the Problem Statement, and expanded its environment and goals sections.
- **Safety and security.** Co-authored the Hazard Analysis: the safety and security requirements, out-of-scope hazards, and the roadmap.
- **Quality assurance.** Reviewed team deliverables, maintained the feedback checklists for each work item, and focused on documentation quality (hazard analysis, problem statement, V&V report).
- **Process.** Co-Scrum Master: ran sprint tracking through GitHub issues and kept the team's workflow on schedule.

---

## Acknowledgements

- **Dr. Mehdi Moradi**, project supervisor.
- **Dr. Spencer Smith** and the McMaster Software Engineering capstone teaching team.
- **TorchXRayVision**, J. P. Cohen et al., *"TorchXRayVision: A library of chest X-ray datasets and models"*, MIDL 2022 ([arXiv:2111.00595](https://arxiv.org/abs/2111.00595)).

## License

Released under the [MIT License](LICENSE). © 2024 MedTech Visionaries: Allison Cook, Ibrahim Issa, Mohaansh Pranjal, Nathaniel Hu, Tushar Aggarwal.
