[Русский](README.md) · [English](README.en.md) · [简体中文](README.zh.md)

<div align="center">
  <img src="logo.png" width="100" alt="AltFy">

# AltFy

**VPN, обход DPI и прокси для Telegram в одном приложении для Windows**

[**Скачать для Windows x64**](https://github.com/onique-king/AltFy/releases/latest) · [Telegram](https://t.me/AltFyProject) · [Что нового](https://github.com/onique-king/AltFy/releases) · [Сообщить об ошибке](https://github.com/onique-king/AltFy/issues)

</div>

![Главный экран AltFy с переключателями VPN, DPI и Telegram](docs/screenshots/home.png)

| Выбор сервера и проверка пинга | Настройки интерфейса и автозапуска |
| :---: | :---: |
| [![Список VPN-серверов](docs/screenshots/vpn.png)](docs/screenshots/vpn.png) | [![Настройки AltFy](docs/screenshots/settings.png)](docs/screenshots/settings.png) |

*Серверы и пинг на скриншотах приведены для примера. Для VPN нужна своя подписка или ключ.*

## Выберите режим

| | Возможности |
| --- | --- |
| **VPN** | TUN или системный прокси, маршрутизация по приложениям, Kill Switch и переподключение. |
| **DPI** | Автоматический подбор стратегий Zapret и ByeDPI. Сам по себе этот режим не скрывает IP. |
| **Telegram** | Локальный TG-WS прокси для Telegram без включения VPN во всей системе. |

## Быстрый старт

1. Скачайте **EXE** для обычной установки или **MSI** для Windows Installer. Достаточно одного файла.
2. Запустите AltFy. При первом использовании клиент скачает нужные сетевые компоненты.
3. На вкладке **VPN** нажмите **Добавить подписку или ключ**. После импорта нажмите **Пинг всех**, выберите сервер и нажмите **Подключить**.

Повторный запуск открывает работающее окно, даже если AltFy свёрнут в трей. Для TUN и Zapret подтвердите перезапуск с правами администратора, затем повторите действие. Завершить сеанс можно в разделе **Настройки → Безопасность**.

По умолчанию провайдер подписки получает HWID. Перед импортом это можно отключить в разделе **Настройки → Безопасность**. [Подробнее о данных](PRIVACY.md)

## Частые вопросы

<details>
<summary>Что выбрать на главном экране — TUN или Proxy?</summary>

**TUN** направляет трафик через виртуальный сетевой адаптер. Для него нужны права администратора. Выбирайте этот режим, если нужен Kill Switch или приложение игнорирует системный прокси.

**Proxy** работает без повышения прав. Программы, которые не используют настройки прокси Windows, могут выходить в сеть напрямую.

</details>

<details>
<summary>Что делать, если после сбоя пропал интернет?</summary>

Откройте **Настройки → Проверка соединения → Диагностика подключения**. Если доступ заблокировал Kill Switch, повторите подключение к VPN.

Чтобы вернуть прежние настройки прокси и DNS, выберите **Восстановление сети**. Это отключит VPN, DPI и Kill Switch. После этого трафик может идти напрямую.

</details>

<details>
<summary>Как сохранить настройки перед переустановкой?</summary>

Откройте **Настройки → Устройство и сброс → Копия настроек → Экспорт**. Файл можно импортировать в том же профиле Windows. Ссылки подписок, ключи VPN и секрет Telegram сохраните отдельно.

</details>

<details>
<summary>Как проверить установщик 2.0.1</summary>

Проверьте наличие подписи Windows Authenticode в свойствах установщика и сверьте издателя с описанием выпуска. Заявка в SignPath находится на рассмотрении. Сравните результат команды PowerShell для своего файла с записью в `SHA256SUMS.txt` из того же релиза.

```powershell
Get-FileHash .\AltFy-x64-setup.exe -Algorithm SHA256
Get-FileHash .\AltFy-x64.msi -Algorithm SHA256
```

При обновлении через приложение AltFy проверяет отдельную подпись Ed25519.

</details>

## Автор проекта

<a href="https://github.com/onique-king"><img src="https://avatars.githubusercontent.com/u/317964556?s=96" width="48" height="48" align="left" alt="Аватар onique-king"></a>

**[onique-king](https://github.com/onique-king)**<br>
Разработка и поддержка AltFy

<br clear="left">

## На связи

Новости версий и советы по настройке — в [@AltFyProject](https://t.me/AltFyProject).

Нашли ошибку? [Создайте Issue](https://github.com/onique-king/AltFy/issues/new) и укажите версии Windows и AltFy, режим подключения и шаги для повторения. Скройте ключи, QR-коды, ссылки подписок и HWID.

---

[Code signing policy](RELEASING.md#code-signing-policy) · [Сборка](BUILD.md) · [Планы](ROADMAP.md) · [Лицензия MIT](LICENSE.ru.md) · [Сторонние компоненты](THIRD_PARTY.md)
