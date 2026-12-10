# syntax=docker/dockerfile:1

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY backend/Stuffsus.Api/Stuffsus.Api.csproj backend/Stuffsus.Api/
RUN dotnet restore backend/Stuffsus.Api/Stuffsus.Api.csproj
COPY backend/Stuffsus.Api/ backend/Stuffsus.Api/
RUN dotnet publish backend/Stuffsus.Api/Stuffsus.Api.csproj \
    -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:11.0 AS final
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:5080 \
    STUFFSUS_ROOT=/app \
    STUFFSUS_WEBROOT=/app/wwwroot \
    STUFFSUS_DATA_DIR=/app/data
COPY --from=build /app/publish .
COPY wwwroot/ /app/wwwroot/
RUN mkdir -p /app/data/backups /app/wwwroot/uploads \
    && chown -R app:app /app
USER app
EXPOSE 5080
VOLUME ["/app/data", "/app/wwwroot/uploads"]
ENTRYPOINT ["dotnet", "Stuffsus.Api.dll"]
