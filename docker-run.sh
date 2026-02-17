#!/bin/bash
# Скрипт для запуска CodeSentry в Docker

echo "🚀 Запуск CodeSentry в Docker контейнере..."
echo ""

# Проверка Docker
if ! docker info > /dev/null 2>&1; then
    echo "❌ Ошибка: Docker daemon не запущен"
    echo "   Пожалуйста, запустите Docker Desktop или Docker daemon"
    exit 1
fi

# Сборка образа
echo "📦 Сборка Docker образа..."
docker compose build

# Запуск контейнера
echo "🚀 Запуск контейнера..."
docker compose up -d

# Ожидание запуска
echo "⏳ Ожидание запуска сервиса..."
sleep 5

# Проверка здоровья
echo "🏥 Проверка здоровья сервиса..."
curl -s http://localhost:3000/health | jq . || echo "Сервис ещё запускается..."

echo ""
echo "✅ Контейнер запущен!"
echo "📊 Health check: http://localhost:3000/health"
echo "📝 Логи: docker compose logs -f app"
echo "🛑 Остановка: docker compose down"
