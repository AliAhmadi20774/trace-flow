# Trace Flow

Trace Flow is an internal system for tracking `Batch`es after production. Each batch is associated with a `Device`, passes through a `Workflow`, and stores an approval record, explanation, and attachment for each stage.

## Quick Start

1. Read the prerequisites and PostgreSQL connection instructions in [Local setup](docs/01-getting-started/02-local-setup.md).
2. Create an administrator account after starting the services.
3. Create a workflow and a device from **Devices**.
4. Register a batch from **Batches** and approve its stages.

## Documentation

- [Complete documentation index](docs/README.md)
- [Product overview and scope](docs/01-getting-started/01-overview.md)
- [User guide](docs/02-user-guide/)
- [Code map and architecture](docs/03-technical-reference/01-architecture.md)
- [Folder and file structure](docs/03-technical-reference/02-folder-structure.md)
- [API contract](docs/03-technical-reference/04-api.md)
- [Migration chain](docs/03-technical-reference/05-migrations.md)
- [Deployment and backups](docs/04-operations/01-deployment.md)
- [Testing and quality assurance](docs/05-development/01-testing.md)

The default user-interface language is Persian. Use the language button in the application's top bar to switch between Persian and English.