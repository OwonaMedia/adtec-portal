-- Startinhalt der Wissensbasis aus dem vom Nutzer gelieferten Seitentext. Nur wenn leer; danach unter /chat pflegbar.
insert into knowledge (kind, lang, title, keywords, body)
select * from (values
 ('service','en','Our services','services offer offers provide do construction engineering',
  'ADTEC Construction offers: residential and commercial construction; property development; road construction and drainage works; foundations and structural works; renovation and maintenance; project management and consultancy; construction procurement and supervision.'),
 ('service','en','Residential and commercial construction','house home building residential commercial build dream',
  'We build residential and commercial buildings, big or small.'),
 ('service','en','Property development','property development develop land real estate',
  'We support property development projects.'),
 ('service','en','Road construction and drainage','road roads drainage',
  'We carry out road construction and drainage works.'),
 ('service','en','Foundations and structural works','foundation foundations structural structure',
  'We carry out foundations and structural works.'),
 ('service','en','Renovation and maintenance','renovation renovate maintenance repair',
  'We renovate and maintain buildings.'),
 ('service','en','Project management and consultancy','project management consultancy consulting advice supervision procurement',
  'We offer project management and consultancy, as well as construction procurement and supervision.'),
 ('faq','en','Why work with us','why quality materials workmanship transparent flexible budget timely delivery',
  'Quality materials and workmanship; professional project supervision; transparent and accountable service; competitive and flexible budgets; commitment to timely delivery.'),
 ('faq','en','Location and contact','where location located address contact phone call email buea cameroon',
  'We are located in Buea, South-West Region, Cameroon. Phone and email are not yet published here; please ask for a staff member (reply HUMAN).'),
 ('service','fr','Nos services','services offre proposez construction ingenierie',
  'ADTEC Construction propose : construction résidentielle et commerciale ; promotion immobilière ; construction de routes et travaux de drainage ; fondations et gros œuvre ; rénovation et maintenance ; gestion de projet et conseil ; achats et supervision de chantier.'),
 ('faq','fr','Pourquoi nous choisir','pourquoi qualite materiaux budget delais transparent',
  'Matériaux et travaux de qualité ; supervision professionnelle ; service transparent et responsable ; budgets compétitifs et flexibles ; respect des délais.'),
 ('faq','fr','Lieu et contact','ou lieu adresse contact telephone email buea cameroun',
  'Nous sommes à Buea, région du Sud-Ouest, Cameroun. Téléphone et e-mail ne sont pas encore publiés ici ; demandez un collaborateur (répondez HUMAN).')
) v(kind, lang, title, keywords, body)
where not exists (select 1 from knowledge);
