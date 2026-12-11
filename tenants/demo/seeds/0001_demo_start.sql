-- Demo-Startinhalt (Ring 0): neutrale Platzhalter, keine Kundendaten, keine echten Projekte.
insert into knowledge (kind, lang, title, keywords, body)
values
 ('info','en','About the demo portal','demo portal ring 0 test release',
  'This is the demo tenant (Ring 0). It exists only to test new releases before they reach real tenants. It contains no customer data and no real projects.'),
 ('info','fr','À propos du portail démo','demo portail ring 0 test version',
  'Ceci est le mandant de démonstration (Ring 0). Il sert uniquement à tester les nouvelles versions avant leur déploiement chez les vrais mandants. Il ne contient aucune donnée client et aucun projet réel.');
