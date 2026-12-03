-- Gewerbebauten (Hotels u. a.) in der Wissensbasis; Aussagen nur aus dem gelieferten Seitentext, keine Referenzen behauptet.
insert into knowledge (kind, lang, title, keywords, body)
select * from (values
 ('service','en','Commercial and business buildings','hotel hotels guesthouse restaurant office shop store school warehouse commercial business building',
  'Besides homes, ADTEC Construction builds and renovates commercial buildings such as hotels, guesthouses, restaurants, offices, shops, schools and warehouses. Planning, permits, supervision and budgets work as for houses; larger buildings may need engineer-signed structural calculations and an environmental assessment (rules not verified, please confirm with the council). Tell us your location and ideas and we will discuss the next steps.'),
 ('service','fr','Bâtiments commerciaux et d’affaires','hôtel hôtels maison d hôtes restaurant bureau boutique commerce école entrepôt commercial entreprise bâtiment',
  'Outre les maisons, ADTEC Construction construit et rénove des bâtiments commerciaux : hôtels, maisons d’hôtes, restaurants, bureaux, commerces, écoles et entrepôts. Planification, permis, supervision et budgets fonctionnent comme pour les maisons ; les bâtiments plus grands peuvent exiger des calculs de structure signés par un ingénieur et une étude d’impact environnemental (règles non vérifiées, à confirmer auprès de la commune). Indiquez-nous votre emplacement et vos idées pour discuter des prochaines étapes.')
) as v(kind, lang, title, keywords, body)
where not exists (select 1 from knowledge where title = v.title);
