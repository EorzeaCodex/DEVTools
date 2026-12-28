const templates = {
	h2: `<h2 class="gs_title"><img src="/Assets/images/GoldSaucer/star.png"></h2>`,
	h3: `<h3 class="gs_circle"></h3>`,
	h4: `<h4 class="gs_sm_head"></h4>`,
	p: `<p class="gs_text_default"></p>`,
	p_red: `<p class="gs_text_red"></p>`,
	img: `<div class="gs_wrapper_images"><img src="https://lds-img.finalfantasyxiv.com/h/9/FgM897Tv5TnhUN7HpKGHjYbXpg.jpg"/></div>`,
	group: `<div class="gs_group"></div>`,
	ground_mahjong: `<div class="gs_ground_mahjong"></div>`,
	anno: `<div class="gs_annotation gs_space-32"><h5 class="gs_annotation_title">Совет</h5><p class="gs_annotation_text">Информация...</p></div>`,
	table: `<table class="gs_guide_table"><thead><tr><th>Заголовок 1</th><th>Заголовок 2</th></tr></thead><tbody><tr><td>Ячейка 1</td><td>Ячейка 2</td></tr></tbody></table>`,
	guide_list: `<ul class="gs_guide_list"><li>Пункт списка</li></ul>`,
	rule_list: `<ul class="gs_rule"><li><h3 class="gs_rule_title">Название</h3><img src="https://lds-img.finalfantasyxiv.com/h/9/FgM897Tv5TnhUN7HpKGHjYbXpg.jpg"/><p>Описание правила</p></li></ul>`,
	icon_table: `<table class="gs_table"><thead><tr><th colspan="2">Item</th><th>Effect</th></tr></thead><tbody><tr><td class="gs_table_item"><div class="gs_ico_table_box"><img src="https://lds-img.finalfantasyxiv.com/h/9/FgM897Tv5TnhUN7HpKGHjYbXpg.jpg" class="gs_ico_table"/><i class="gs_ico_table_frame"></i></div></td><td>Название</td><td>Описание</td></tr></tbody></table>`,
	quest: `<h3 class="gs_quest"><a href="#" class="eorzeadb_link">Название квеста</a></h3><div class="gs_quest_info"><img src="https://lds-img.finalfantasyxiv.com/h/9/FgM897Tv5TnhUN7HpKGHjYbXpg.jpg"/><ul class="gs_quest__info"><li class="level">Level</li><li class="place">Место</li><li class="npc">NPC</li><li class="terms">Условия</li></ul></div>`,
};

const menuGroups = [
	{
		label: "Заголовки",
		items: [
			{id: "h2", n: "Заголовок H2"},
			{id: "h3", n: "Заголовок H3"},
			{id: "h4", n: "Заголовок H4"},
		],
	},
	{
		label: "Текст",
		items: [
			{id: "p", n: "Абзац"},
			{id: "p_red", n: "Красный текст"},
		],
	},
	{
		label: "Медиа",
		items: [{id: "img", n: "Картинка"}],
	},
	{
		label: "Таблицы и списки",
		items: [
			{id: "table", n: "Таблица"},
			{id: "icon_table", n: "Таблица с иконками"},
			{id: "guide_list", n: "Список"},
			{id: "rule_list", n: "Список правил"},
			{id: "quest", n: "Блок квеста"},
		],
	},
	{
		label: "Контейнеры",
		items: [
			{id: "group", n: "Группа"},
			{id: "ground_mahjong", n: "Группа Mahjong"},
			{id: "anno", n: "Аннотация"},
		],
	},
];
