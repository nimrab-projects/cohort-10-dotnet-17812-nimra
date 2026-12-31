# TaskFlow

TaskFlow is a full-stack task management application with role-based access, dashboards, task assignment, filtering, audit history, and a React interface. The API is built with ASP.NET Core and EF Core; the frontend is a Vite-powered React application.

## Features

- User registration and login with BCrypt password hashing and JWT bearer authentication.
- `Admin` and `User` roles. Registration always creates a regular user; admin access is not self-selectable.
- Task create, read, update, assignment, filtering, search, CSV/JSON export, and soft delete/restore.
- JSON task import and authenticated SignalR real-time task-change updates.
- Task ownership checks: regular users can access only their own tasks; admins can manage workspace tasks.
- Dashboard status counts, weekly activity charts, workload summaries, and admin-only audit-log views.
- EF Core SQL Server persistence, schema migrations, and development-only demo seeding.
- Serilog console and rolling file logging, database audit records, and centralized exception handling.

## Technology

- .NET 10 LTS / ASP.NET Core Web API
- Entity Framework Core 10 and SQL Server
- React 18, Vite 6, and JavaScript
- Serilog
- xUnit, ASP.NET Core integration testing, and isolated in-memory SQLite
- Coverlet coverage collection
- SonarQube configuration and optional CodeRabbit review

## Architecture

```text
React/Vite browser client
    | JSON requests with JWT bearer token
    v
ASP.NET Core controllers -> task/auth/audit services -> EF Core -> SQL Server
                                               |
                                               +-> AuditLogs table
ASP.NET Core request/error logging -> Serilog console and rolling files
```

## Repository layout

```text
backend/
  TaskFlow.API/
    Controllers/       Authentication, tasks, and admin audit-log endpoints
    Data/              DbContext, design-time factory, seeder, migrations
    DTOs/              API request and response types
    Middleware/        Global exception handling
    Models/            EF Core entities
    Services/           Task, token, and audit services
  TaskFlow.Tests/      xUnit unit and HTTP integration tests
frontend/
  src/                 React application and styles
.github/workflows/     Build, test, coverage, optional SonarQube workflow
.coderabbit.yaml       Automated review preferences
sonar-project.properties
```

## Requirements

- .NET 10 SDK
- Node.js 20 or newer and npm
- SQL Server (local SQL Server, LocalDB, or a reachable SQL Server instance)

The API listens on `http://localhost:5000` when started with its included Development launch profile. The frontend defaults to `http://localhost:5173` and calls `http://localhost:5000/api`.

## Configuration and secrets

`appsettings.json` contains non-secret defaults only. Use .NET User Secrets for local development; do not put real connection strings or JWT keys into tracked files.

From the repository root, set the SQL Server connection string:

```powershell
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "<your SQL Server connection string>" --project backend\TaskFlow.API\TaskFlow.API.csproj
```

Generate and store a new JWT signing key without printing it:

```powershell
$bytes = [byte[]]::new(32)
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$key = [Convert]::ToBase64String($bytes)
dotnet user-secrets set "Jwt:Key" $key --project backend\TaskFlow.API\TaskFlow.API.csproj
Remove-Variable key, bytes, rng
```

Environment variables can be used instead:

```text
ConnectionStrings__DefaultConnection
Jwt__Key
```

`backend/TaskFlow.API/appsettings.example.json` and `frontend/.env.example` are safe examples. `appsettings.Development.json`, local `.env` files, secrets files, logs, build outputs, test results, and SQL backups are ignored by Git.

The Development seeder creates demo accounts for local testing. The React demo-account picker is included only in Vite development builds. Do not use the sample accounts or development seeding in a production deployment.

## Database and migrations

The EF model defines `Users`, `Tasks`, and `AuditLogs`. `Users.Email` is unique; each task has a required assignee foreign key to `Users.Id`. Tasks include `IsDeleted` and nullable `DeletedAt`; a global query filter hides soft-deleted tasks from normal reads and dashboard counts.

The application uses `Database.MigrateAsync()` at startup. It does not call `EnsureCreated`, drop tables, or reset the database. A fresh database is created from the migrations. Normal future schema changes should be made by creating and applying forward migrations:

```powershell
dotnet tool restore
dotnet tool run dotnet-ef migrations add <MigrationName> --project backend\TaskFlow.API\TaskFlow.API.csproj --startup-project backend\TaskFlow.API\TaskFlow.API.csproj
dotnet tool run dotnet-ef database update --project backend\TaskFlow.API\TaskFlow.API.csproj --startup-project backend\TaskFlow.API\TaskFlow.API.csproj
```

The existing local database was checked with `DBCC CHECKDB`, backed up, and verified with `RESTORE VERIFYONLY` before migration. Its pre-existing schema was matched against `BaselineExistingDatabase`; only the migration-history table was added for the baseline, and `AddTaskSoftDelete` added two columns. The pre-migration backup is stored locally under `backups/` and is ignored by Git. Existing user, task, and audit-log row counts were unchanged.

For another pre-existing database without EF migration history, **do not run the initial migration blindly**. Back up and verify the database, compare its schema to the baseline migration, and record the baseline migration in `__EFMigrationsHistory` before applying later migrations. If the schema differs, create a reviewed forward migration instead of marking it as baselined.

## Authentication and authorization

- `POST /api/auth/register` registers a regular user.
- `POST /api/auth/login` verifies a BCrypt hash and returns a JWT.
- Send the JWT as `Authorization: Bearer <token>`.
- Task endpoints require authentication and enforce task ownership for regular users.
- Admin-only audit endpoints use the `Admin` role.
- Deleted tasks are visible only through the authenticated `includeDeleted=true` task-list option; restore is allowed for the assignee or an admin.

## API documentation

Run the API in Development and open `http://localhost:5000/swagger`. A request sample for login, task operations, deletion, and restoration is in [backend/TaskFlow.API/TaskFlow.http](backend/TaskFlow.API/TaskFlow.http).

## Run the application

From the repository root, after configuring User Secrets:

```powershell
dotnet restore backend\TaskFlow.API\TaskFlow.API.csproj
dotnet tool restore
dotnet tool run dotnet-ef database update --project backend\TaskFlow.API\TaskFlow.API.csproj --startup-project backend\TaskFlow.API\TaskFlow.API.csproj
dotnet run --project backend\TaskFlow.API\TaskFlow.API.csproj
```

In another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. To override the API URL, copy `frontend/.env.example` to an ignored local `.env` file and set `VITE_API_URL`.

## Tests and code coverage

The tests use isolated databases: service tests use EF Core InMemory, and HTTP integration tests use a separate in-memory SQLite database. They cover registration/login and password hashing, JWT and role authorization, task ownership/assignment/CRUD/filtering, soft delete/restore, audit history, and exception responses/logging.

Run all tests and collect Cobertura and OpenCover reports:

```powershell
dotnet test backend\TaskFlow.Tests\TaskFlow.Tests.csproj --settings backend\TaskFlow.Tests\coverlet.runsettings --collect:"XPlat Code Coverage"
```

Reports are written under `backend/TaskFlow.Tests/TestResults/`; generated migrations are excluded from coverage measurement.

## SonarQube

`sonar-project.properties` describes backend/frontend sources, generated-file exclusions, and coverage report paths. The GitHub Actions SonarQube job is skipped unless the repository variable `SONAR_HOST_URL` is configured. Add `SONAR_TOKEN` as a GitHub Actions secret to enable authenticated analysis. The analysis uses the .NET scanner and the OpenCover report; this project does not fabricate a local SonarQube result when no server/token is available.

For local analysis, install `dotnet-sonarscanner`, set `SONAR_HOST_URL` and `SONAR_TOKEN` in the shell, then run the scanner `begin`, backend build/test with the coverage settings above, and scanner `end`. Keep the token out of source files and command output.

## CodeRabbit and GitHub Actions

`.coderabbit.yaml` enables automatic review preferences and repository-specific review guidance. To receive reviews, install/authorize the CodeRabbit GitHub App for the repository and open a pull request; a local configuration file alone cannot run CodeRabbit.

`.github/workflows/ci.yml` builds the React frontend, builds the API, runs xUnit integration/unit tests, and uploads backend coverage. These tests use SQLite and do not require database credentials in GitHub. To enable the optional SonarQube job, configure the `SONAR_HOST_URL` repository variable and `SONAR_TOKEN` secret.
