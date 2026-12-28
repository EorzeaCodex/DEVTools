<p align="center">
  <a href="https://nodejs.org/en/download"><img alt="Node.js 22 или новее" src="https://img.shields.io/badge/Node.js-22%2B-43853D?style=for-the-badge&amp;logo=nodedotjs&amp;logoColor=white"></a>
</p>

# DEVTools

Здесь собраны инструменты, которыми мы пользуемся при обновлении [FFXIV Job Guide RU](https://ff14jobguide.ru). В редакторе комбо можно собрать цепочку умений и сразу посмотреть, как она выглядит на странице профессии. Ещё есть поиск по иконкам умений и редактор статей для Gold Saucer.

Перед правкой можно [сделать копию страницы](LOCAL.md#резервные-копии), а потом вернуть из неё отдельный файл.

## Как запустить

Для работы нужен Node.js 22 или новее. Базу умений и стили сервер берёт из локальной копии [сайта](https://github.com/EorzeaCodex/FFXIVJobGuideRU), поэтому папки обоих репозиториев должны лежать рядом.

```text
GitHub/
├── DEVTools/
└── FFXIVJobGuideRU/
```

В Windows достаточно запустить `Start.cmd`. Из терминала можно запустить сервер командой `node server.js` в папке `DEVTools`.

[Панель](http://127.0.0.1:5500/DEVTools/) откроется сама. Удобно держать [сайт](http://127.0.0.1:5500/) в соседней вкладке — после сохранения комбо страница профессии обновится автоматически.

**«Сохранить в DB»** записывает изменения прямо в `FFXIVJobGuideRU/DB/Combo/`. Если пока хочешь сохранить только черновик, нажми **«Скачать JSON»**.

[Настройка путей, порта и автообновления](LOCAL.md)

> [!WARNING]
> FINAL FANTASY is a registered trademark of Square Enix Holdings Co., Ltd.
>
> FINAL FANTASY XIV © SQUARE ENIX CO., LTD. All rights reserved.
>
> We are not affiliated with SQUARE ENIX CO., LTD. in any way.
>
> Please see the [FINAL FANTASY XIV Materials Usage License](https://support.na.square-enix.com/rule.php?id=5382&tag=authc) for further information.
