#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/backend/Stuffsus.Api"
dotnet run \
  --urls http://localhost:5080 \
  --Logging__LogLevel__Default=Warning \
  --Logging:LogLevel:Microsoft.EntityFrameworkCore=Warning
