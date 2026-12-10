# Butter Scan

Scanner de documents personnel, élégant et 100 % gratuit. C'est une web app installable (PWA)
qui fonctionne sur iPhone et Android, hors ligne, sans compte et sans serveur : vos documents
ne quittent jamais votre téléphone.

## Fonctionnalités

**Numérisation**
- Détection des bords en direct (OpenCV) et capture automatique dès que le document est stable
- Mode multipage, import depuis la galerie, import de PDF existants
- Mode **Identité** : recto puis verso, recadrés au format carte (85,6 × 54 mm)
- Recadrage manuel avec loupe, poignées de coins et de bords, bouton « Auto »
- Filtres : Magique (supprime les ombres, blanchit le papier), Couleur, Gris, N&B, Original

**PDF et partage**
- PDF généré automatiquement, partagé en un geste via le menu natif (WhatsApp, Mail, AirDrop, Fichiers…)
- Qualité Légère, Standard ou Maximale, et **taille maximale** (1, 2 ou 5 Mo) pour les sites administratifs
- **Texte sélectionnable** : OCR en français, sur le téléphone, intégré au PDF
- Pièce d'identité : recto et verso sur une seule page A4, à taille réelle
- **Filigrane** anti-fraude (« Dossier de location – Agence X »)

**Édition**
- **Signature** manuscrite enregistrée, que l'on pose et redimensionne sur n'importe quelle page
- **Masquage** de zones sensibles (IBAN, numéro de sécurité sociale), définitif dans le PDF
- Rotation, réorganisation des pages par glisser-déposer, suppression
- Extraction de pages en nouveau PDF, **fusion** de plusieurs documents

**Organisation et sécurité**
- Dossiers, renommage rapide, recherche dans le nom **et dans le texte** des documents
- **Verrouillage Face ID / empreinte** (WebAuthn)
- Thème clair ou sombre automatique

## Mise en ligne gratuite sur Vercel (une seule fois)

1. Créez un compte gratuit sur https://vercel.com avec **« Continue with GitHub »**.
2. Cliquez sur **Add New… → Project**, puis importez le dépôt `butter-scan`.
3. Vercel détecte Vite tout seul. Cliquez sur **Deploy**.
4. Dans **Settings → Git → Production Branch**, choisissez la branche qui contient ce code
   (ou fusionnez-la d'abord dans `main`).
5. Vous obtenez une adresse du type `https://butter-scan-xxxx.vercel.app`.

Chaque `git push` redéploie automatiquement. Le dépôt peut rester privé.

## Installer l'app sur le téléphone

**iPhone (Safari)** : ouvrez l'adresse Vercel, touchez **Partager** puis **Sur l'écran d'accueil**.
Lancez toujours l'app depuis cette icône : c'est ce qui protège le stockage des documents.

**Android (Chrome ou Samsung Internet)** : ouvrez l'adresse, puis menu ⋮ → **Installer l'application**.

Au premier lancement, autorisez la caméra. Pour le verrouillage, activez-le dans Réglages → Confidentialité.
Sur iPhone, une clé d'accès (passkey) « Butter Scan » est alors enregistrée dans vos mots de passe.

> Conseil iPhone : si la mise au point de très près est floue (pièce d'identité), choisissez
> l'objectif « Caméra arrière triple » dans Réglages → Objectif, pour profiter du mode macro.

## Développement

```bash
npm install
npm run dev      # serveur local (la caméra exige HTTPS ou localhost)
npm run build    # build de production dans dist/
npm test         # tests de détection et des filtres (Node ≥ 22.18)
npm run check    # vérification des types
```

Pile technique : Svelte 5 + Vite, OpenCV.js (détection et filtres, dans un Web Worker),
pdf-lib (génération du PDF, dans un Web Worker), Tesseract.js avec les données françaises (OCR),
pdf.js (import de PDF), IndexedDB (stockage local), Workbox (hors ligne).
