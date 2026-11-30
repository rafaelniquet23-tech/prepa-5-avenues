/* =====================================================================
   PRODUITS ET SEUILS — le seul fichier à modifier pour changer un produit.
   Repris de la feuille « 5 Avenues » (logiciel actuel).

   Une ligne = un produit :
     id       identifiant court, sans espace ni accent (ne plus le changer ensuite)
     nom      nom affiché
     unite    « g » pour les grammes, sinon l'unité du contenant
     note     précision affichée sous le nom (facultatif)
     pas      valeur ajoutée ou retirée par les boutons + et −
     dimLun   [mini, maxi] le dimanche et le lundi      (null = case vide)
     marSam   [mini, maxi] du mardi au samedi           (null = case vide)
     rang     ordre dans le planning (99 = hors planning, en fin de liste)
     duree    minutes de préparation (0 = hors planning)
     bloc     préparations faites ensemble (« aïoli », « tranchage ») : durée comptée une fois
     parPortion  aïoli : quantité par portion (la quantité devient un nombre de portions)

   Après une modification : relancer la fabrication du .exe (voir README, « Modifier un produit »).
   Les services déjà saisis gardent les seuils de l'époque.
   ===================================================================== */

export const RAYONS = ["Entrées", "Plats", "Sauces", "Desserts", "Tranchage"];

export const PRODUITS = [
  // ---------- Entrées ----------
  { rayon: "Entrées", id: "oeufs",      nom: "Œufs durs",          unite: "pièces",    note: "",          pas: 1,   dimLun: [25, null], marSam: [30, 40],  rang: 18.5, duree: 15, bloc: "aïoli" },
  { rayon: "Entrées", id: "poireaux",   nom: "Poireaux",           unite: "g",         note: "",          pas: 50,  dimLun: [400, 800], marSam: [700, 900], rang: 5,  duree: 5 },
  { rayon: "Entrées", id: "cacahuetes", nom: "Cacahuètes mixées",  unite: "petit bac", note: "",          pas: 0.5, dimLun: [0.5, 1],   marSam: [1, 1],     rang: 31, duree: 5 },
  { rayon: "Entrées", id: "crudites",   nom: "Crudités",           unite: "g",         note: "grand bac", pas: 50,  dimLun: [300, 500], marSam: [600, null], rang: 29, duree: 5 },
  { rayon: "Entrées", id: "veloute",    nom: "Velouté",            unite: "petit bac", note: "",          pas: 0.5, dimLun: [1, 2],     marSam: [2, 2],     rang: 13, duree: 15 },
  // À CONFIRMER : mardi-samedi mini 2 / maxi 1 (maxi inférieur au mini → « À faire » sans quantité)
  { rayon: "Entrées", id: "croutons",   nom: "Croûtons",           unite: "petit bac", note: "plastique", pas: 0.5, dimLun: [1, 2],     marSam: [2, 1],     rang: 10, duree: 5 },

  // ---------- Plats ----------
  { rayon: "Plats", id: "carottes",     nom: "Carottes aïoli",          unite: "pièces",   note: "3 par portion",       pas: 1,    dimLun: [24, 30],   marSam: [30, 36],   rang: 18.1, duree: 15, bloc: "aïoli", parPortion: 3 },
  { rayon: "Plats", id: "pdt",          nom: "Pommes de terre aïoli",   unite: "pièces",   note: "5 par portion",       pas: 1,    dimLun: [40, 50],   marSam: [50, 60],   rang: 18.2, duree: 15, bloc: "aïoli", parPortion: 5 },
  { rayon: "Plats", id: "choufleur",    nom: "Chou-fleur aïoli",        unite: "pièces",   note: "2 par portion",       pas: 1,    dimLun: [16, 20],   marSam: [20, 24],   rang: 18.3, duree: 15, bloc: "aïoli", parPortion: 2 },
  { rayon: "Plats", id: "haricots",     nom: "Haricots verts aïoli",    unite: "g",        note: "60 g par portion",    pas: 60,   dimLun: [500, 700], marSam: [600, 720], rang: 18.4, duree: 15, bloc: "aïoli", parPortion: 60 },
  { rayon: "Plats", id: "poissons",     nom: "Poissons",                unite: "pièces",   note: "",                    pas: 1,    dimLun: [8, 10],    marSam: [10, 12],   rang: 16, duree: 5 },
  { rayon: "Plats", id: "suggestion",   nom: "Plats mijotés / Suggestion", unite: "portions", note: "",                 pas: 1,    dimLun: [10, 20],   marSam: [20, 20],   rang: 1,  duree: 30 },
  { rayon: "Plats", id: "saucisses",    nom: "Saucisses cuites",        unite: "pièces",   note: "",                    pas: 1,    dimLun: [10, 30],   marSam: [30, 40],   rang: 19, duree: 5 },
  { rayon: "Plats", id: "puree",        nom: "Purée",                   unite: "gastro ½", note: "1,5 kg",              pas: 0.5,  dimLun: [1, null],   marSam: [1, 2],     rang: 4,  duree: 20 },
  // À CONFIRMER : mardi-samedi mini vide / maxi 0,5
  { rayon: "Plats", id: "jus",          nom: "Jus réduit",              unite: "bac 1/9",  note: "petit bac plastique", pas: 0.5,  dimLun: [0.5, null], marSam: [null, 0.5], rang: 27, duree: 5 },
  { rayon: "Plats", id: "croque",       nom: "Croque-monsieur",         unite: "pièces",   note: "",                    pas: 1,    dimLun: [8, 10],    marSam: [12, 14],   rang: 9,  duree: 15 },
  { rayon: "Plats", id: "coquillettes", nom: "Coquillettes",            unite: "grand bac", note: "",                   pas: 0.5,  dimLun: [1, 2],      marSam: [1, 2],     rang: 30, duree: 5 },
  { rayon: "Plats", id: "viande",       nom: "Viande hachée 120 g",     unite: "pièces",   note: "",                    pas: 1,    dimLun: [8, 10],    marSam: [8, 12],    rang: 33, duree: 5 },
  { rayon: "Plats", id: "steak",        nom: "Steak à cheval 120 g",    unite: "pièces",   note: "",                    pas: 1,    dimLun: [4, 6],     marSam: [4, 6],     rang: 99, duree: 0 },
  { rayon: "Plats", id: "frites",       nom: "Frites",                  unite: "bac ½",    note: "",                    pas: 0.25, dimLun: [0.75, 1],  marSam: [1, 1.5],   rang: 20, duree: 15 },

  // ---------- Sauces ----------
  { rayon: "Sauces", id: "bechamel",    nom: "Béchamel",            unite: "g",             note: "",          pas: 50,  dimLun: [400, null], marSam: [500, null], rang: 2,  duree: 10 },
  { rayon: "Sauces", id: "saucecoq",    nom: "Sauce coquillettes",  unite: "g",             note: "",          pas: 50,  dimLun: [200, null], marSam: [300, null], rang: 25, duree: 5 },
  { rayon: "Sauces", id: "tartare",     nom: "Sauce tartare",       unite: "g",             note: "",          pas: 50,  dimLun: [200, null], marSam: [250, null], rang: 24, duree: 5 },
  { rayon: "Sauces", id: "vinaigrette", nom: "Sauce vinaigrette",   unite: "grand biberon", note: "",          pas: 0.5, dimLun: [0.5, 1],    marSam: [1, 2],      rang: 23, duree: 5 },
  { rayon: "Sauces", id: "sauceaioli",  nom: "Sauce aïoli",         unite: "g",             note: "grand bac", pas: 50,  dimLun: [300, null], marSam: [400, null], rang: 22, duree: 5 },
  { rayon: "Sauces", id: "mayo",        nom: "Sauce mayonnaise",    unite: "petit biberon", note: "",          pas: 0.5, dimLun: [1.5, 2],    marSam: [2, 3],      rang: 21, duree: 5 },
  { rayon: "Sauces", id: "pesto",       nom: "Pesto",               unite: "petit biberon", note: "",          pas: 0.5, dimLun: [0.5, null], marSam: [0.5, null], rang: 26, duree: 5 },

  // ---------- Desserts ----------
  { rayon: "Desserts", id: "mousse",    nom: "Mousse",                    unite: "pièces", note: "",    pas: 1,  dimLun: [8, 10],     marSam: [14, 16],     rang: 6,  duree: 20 },
  { rayon: "Desserts", id: "compote",   nom: "Compote",                   unite: "g",      note: "",    pas: 50, dimLun: [500, 800],  marSam: [800, 1000],  rang: 14, duree: 10 },
  { rayon: "Desserts", id: "choux",     nom: "Choux",                     unite: "pièces", note: "",    pas: 1,  dimLun: [12, 25],    marSam: [20, 30],     rang: 3,  duree: 20 },
  { rayon: "Desserts", id: "speculoos", nom: "Spéculoos",                 unite: "g",      note: "bac", pas: 50, dimLun: [200, 200],  marSam: [200, 200],   rang: 99, duree: 0 },
  { rayon: "Desserts", id: "riz",       nom: "Riz au lait",               unite: "g",      note: "",    pas: 50, dimLun: [500, 1000], marSam: [1000, 1500], rang: 15, duree: 5 },
  { rayon: "Desserts", id: "marcellin", nom: "Brick de Saint-Marcellin",  unite: "pièces", note: "",    pas: 1,  dimLun: [8, 8],      marSam: [8, 8],       rang: 28, duree: 5 },
  { rayon: "Desserts", id: "creme",     nom: "Crème pâtissière",          unite: "g",      note: "",    pas: 50, dimLun: [300, 500],  marSam: [500, null],  rang: 11, duree: 5 },

  // ---------- Tranchage ----------
  { rayon: "Tranchage", id: "chorizo",  nom: "Chorizo", unite: "g", note: "", pas: 50, dimLun: [200, 300], marSam: [300, 300], rang: 8, duree: 10, bloc: "tranchage" },
  { rayon: "Tranchage", id: "jambon",   nom: "Jambon",  unite: "g", note: "", pas: 50, dimLun: [300, 500], marSam: [500, 500], rang: 8, duree: 10, bloc: "tranchage" },
  { rayon: "Tranchage", id: "rosette",  nom: "Rosette", unite: "g", note: "", pas: 50, dimLun: [200, 300], marSam: [300, 300], rang: 8, duree: 10, bloc: "tranchage" },
];

/* Heures de bascule : avant 12 h → midi du jour ; de 12 h à 19 h → soir du jour s'il existe ;
   sinon midi du lendemain. Services : midi 7 j/7, soir du mardi au samedi. */
export const SERVICES = {
  basculeMidi: 12,
  basculeSoir: 19,
  joursSoir: [2, 3, 4, 5, 6], // 0 = dimanche … 6 = samedi
};

/* Tablette */
export const TABLETTE = {
  signalDeVieMinutes: 2,
  toleranceHorlogeMinutes: 2,
};
