<p align="center">
  <a href="https://nodejs.org/en/download"><img alt="Node.js 22 или новее" src="https://img.shields.io/badge/Node.js-22%2B-43853D?style=for-the-badge&amp;logo=nodedotjs&amp;logoColor=white"></a>
</p>

# DEVTools

Инструменты для работы над русской версией [FFXIV Job Guide](https://ff14jobguide.ru). Здесь мы сверяем умения после патчей, обновляем перевод и проверяем, как всё выглядит на сайте.

## Как запустить

Понадобится [Node.js 22 или новее](https://nodejs.org/en/download). Устанавливать пакеты через npm не нужно.

Положи `DEVTools` рядом с локальной копией [FFXIVJobGuideRU](https://github.com/EorzeaCodex/FFXIVJobGuideRU). Если работаешь с [JobUpdates](https://github.com/EorzeaCodex/JobUpdates), положи его туда же.

```text
GitHub/
├── DEVTools/
├── FFXIVJobGuideRU/
└── JobUpdates/        # по желанию
```

В Windows запусти `Start.cmd` двойным щелчком. Из терминала можно запустить сервер в папке `DEVTools` командой `node server.js`.

[Панель DEVTools](http://127.0.0.1:5500/) откроется автоматически. В соседней вкладке можно открыть [локальную копию сайта](http://127.0.0.1:5500/index). После сохранения изменений страница обновится сама. Чтобы остановить сервер, нажми `Ctrl+C` в терминале.

## Инструменты

| Раздел | Что можно сделать |
| --- | --- |
| [Редактор профессий](http://127.0.0.1:5500/JobManager) | Создать профессию, изменить описание и ссылки на задания. |
| [Редактор умений](http://127.0.0.1:5500/SkillEditor) | Сверить умения с FFXIV Lodestone, обновить перевод, изменить порядок строк и отредактировать ролевые умения. |
| [Конструктор комбо](http://127.0.0.1:5500/ComboEditor) | Собрать цепочку умений и посмотреть, как она выглядит на странице профессии. |
| [Иконки умений](http://127.0.0.1:5500/SkillViewer) | Найти иконку по профессии или названию умения и скопировать ссылку. |
| [Глобальный поиск](http://127.0.0.1:5500/GlobalSearch) | Сверить умения PvE, PvP, Blue Mage и Beastmaster и пересобрать `GlobalSearch.json`. |
| [Gold Saucer](http://127.0.0.1:5500/GSEditor) | Отредактировать статью или собрать новую в [конструкторе](http://127.0.0.1:5500/GSEditor/builder). |
| [Резервные копии](http://127.0.0.1:5500/Backups) | Сравнить сохранённую версию файла с текущей и при необходимости восстановить её. |


[Настройки сервера и подробные инструкции по работе с редакторами](LOCAL.md)

> [!WARNING]
> FINAL FANTASY is a registered trademark of Square Enix Holdings Co., Ltd.
>
> FINAL FANTASY XIV © SQUARE ENIX CO., LTD. All rights reserved.
>
> We are not affiliated with SQUARE ENIX CO., LTD. in any way.
>
> Please see the [FINAL FANTASY XIV Materials Usage License](https://support.na.square-enix.com/rule.php?id=5382&tag=authc) for further information.
