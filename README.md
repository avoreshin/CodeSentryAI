# CodeSentry

Multi-agent code analysis system for Bitbucket with GigaChat and vector search.

## Quick Start

### Prerequisites

- Docker and Docker Compose
- Node.js 20+ (for local development)

### Setup

1. Clone the repository
2. Copy `.env.example` to `.env` and fill in your credentials:
   ```bash
   cp .env.example .env
   ```

3. Build and run with Docker Compose:
   ```bash
   docker-compose up --build
   ```

4. Verify the service is running:
   ```bash
   curl http://localhost:3000/health
   ```

### Local Development

1. Install dependencies:
   ```bash
   npm install
   ```

2. Run in development mode:
   ```bash
   npm run dev
   ```

3. Build for production:
   ```bash
   npm run build
   npm start
   ```

## Project Structure

```
CodeSentry/
├── src/              # Source code
├── tests/            # Tests
├── docker/           # Docker files
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

## API Endpoints

- `GET /health` - Health check endpoint
- `GET /` - Service info

## Development Status

🚧 Under active development - MVP in progress
