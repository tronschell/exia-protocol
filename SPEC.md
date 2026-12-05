# Exia Package Protocol, version 2

An Exia package is one JSON file, `exia.json`, that tells Exia what to install and which questions to ask
first. Exia draws every screen itself with its own controls, so a package only describes the setup. It never
contains code, markup or styling.

A package can install three kinds of item, in any mix:

| Item type    | Installs                                                                 |
| ------------ | ------------------------------------------------------------------------ |
| `repository` | A manga repository in the Aidoku or Paperback format, and optionally some of its extensions |
| `addon`      | A Stremio addon, optionally configured with the person's answers          |
| `metadata`   | Settings for one of Exia's metadata providers (AniList, Kitsu, MyAnimeList, TMDB) |

The words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

## 1. The file

```json
{
  "$schema": "https://raw.githubusercontent.com/tronschell/exia-protocol/main/schema/exia-package.schema.json",
  "exia": 1,
  "id": "org.example.starter",
  "name": "Starter Pack",
  "description": "Comics and films to start with.",
  "version": "1.0.0",
  "icon": "https://example.org/icon.png",
  "fields": [],
  "items": []
}
```

| Property      | Type    | Required | Rules |
| ------------- | ------- | -------- | ----- |
| `exia`        | integer | yes      | The protocol version: `1` or `2`. A package that uses anything marked *(2)* in this document MUST declare `2`; otherwise `1`. |
| `id`          | string  | yes      | Reverse-DNS, lowercase: `org.example.starter`. At most 100 characters. Exia uses it to tell an update from a new package. |
| `name`        | string  | yes      | 1 to 40 characters. |
| `description` | string  | no       | 1 to 80 characters, one line. |
| `version`     | string  | yes      | Semantic version: `1.0.0`, `2.1.0-beta.1`. |
| `icon`        | string  | no       | `https` URL of a square PNG or JPEG, at least 128 px. |
| `fields`      | array   | no       | Setup fields shared by every item (section 3). At most 20. |
| `items`       | array   | yes      | What to install (section 2). 1 to 50. |

`$schema` is for editors and is ignored by Exia. Clients MUST ignore properties they don't know, so a
package can carry extra data. Clients MUST refuse a package whose `exia` is higher than the version they
support, and SHOULD tell the person to update the app.

## 2. Items

Every item has these properties:

| Property      | Type    | Required | Rules |
| ------------- | ------- | -------- | ----- |
| `type`        | string  | yes      | `repository`, `addon` or `metadata`. |
| `title`       | string  | yes      | 1 to 40 characters. |
| `description` | string  | no       | 1 to 80 characters, one line. |
| `icon`        | string  | no       | `https` URL of a square image. See 2.4 for the fallback. |
| `required`    | boolean | no       | `true`: always installed. Default `false`: the person can switch the item off. |
| `fields`      | array   | no       | Setup fields for this item only (section 3). At most 20. |

An item that is switched off installs nothing, and its fields are not shown.

### 2.1 `repository`

| Property | Type            | Required | Rules |
| -------- | --------------- | -------- | ----- |
| `url`    | string          | yes      | The repository's URL: its base, or its `index.min.json` (Aidoku) or `versioning.json` (Paperback). Templates allowed (section 4). |
| `ids`    | array of string | no       | Extension ids to install from the repository. Without `ids`, only the repository is added and the person picks extensions later. |
| `probe`  | string          | no       | An `https` URL without templates, checked while `url` still waits for answers (2.5). |

The client works out whether the repository is Aidoku or Paperback. Every id in `ids` MUST exist in the
repository at install time, or the install fails.

### 2.2 `addon`

| Property | Type   | Required | Rules |
| -------- | ------ | -------- | ----- |
| `url`    | string | yes      | The addon's manifest URL, ending in `/manifest.json`. Templates allowed. |
| `config` | object | no       | The addon's settings. Keys are 1 to 64 of `A-Z a-z 0-9 _ . -`; values are strings, booleans or integers, and *(2)* lists and objects of those (2.2.2). String values may hold templates. |
| `encoding` | string | no     | *(2)* How `config` becomes the installed URL: `sdk` (default), `pipe`, `base64` or `post` (2.2.1). Only with `config`. |
| `post`   | object | with `post` | *(2)* `{ "url": "https://…", "field": "…" }`: where to send the config and which field of the reply to install (2.2.1). |
| `probe`  | string | no     | An `https` manifest URL without templates, checked while `url` still waits for answers (2.5). Usually the addon's plain manifest: `https://addon.example.com/manifest.json`. |

With `config`, `url` MUST end in `/manifest.json`, and the client installs the SDK's configured URL:

```
<url without /manifest.json>/<encodeURIComponent(JSON of config)>/manifest.json
```

The JSON has its keys sorted (at every level), no whitespace, and `/` left unescaped. Entries whose value
renders to an empty string or an empty list are left out, objects left empty are left out, and so are `$when`
entries whose condition fails (2.2.2). When `config` is empty after that, `url` is installed as it is.

#### 2.2.1 Encodings *(2)*

Addons that aren't built on the SDK read their settings in other shapes. `encoding` names the shape, where `base`
is `url` without `/manifest.json` and the JSON is compact, with keys in the order the package writes them:

| `encoding` | Installed URL |
| ---------- | ------------- |
| `sdk`      | `<base>/<encodeURIComponent(JSON, keys sorted)>/manifest.json`, as above. |
| `pipe`     | `<base>/<key>=<value>\|<key>=<value>/manifest.json`, entries in package order, lists joined with `,`, each value percent-encoded except `,`. Only strings, booleans, integers and lists of those. (Torrentio and addons like it.) |
| `base64`   | `<base>/<standard base64, with padding, of the JSON's UTF-8 bytes>/manifest.json`. (Comet and addons like it.) |
| `post`     | The client sends the JSON as `POST <post.url>` with `Content-Type: application/json`, reads the string at `post.field` in the JSON reply, and installs `<base>/<that string>/manifest.json`. A failed request fails the install of that item. (MediaFusion and addons like it.) |

#### 2.2.2 Lists, objects and `$when` *(2)*

`config` values may be lists and objects, nested at most four levels deep, with templates in any string. An object
with exactly the keys `$when` and `$value` stands for `$value` while the `$when` condition holds (as in 3.2, naming
any `toggle`, `choice` or `multi` field the item can use) and is left out otherwise:

```json
"config": {
  "streaming_provider": { "$when": { "debrid": ["realdebrid", "torbox"] }, "$value": { "service": "{{debrid}}", "token": "{{realdebrid}}{{torbox}}" } },
  "languages": "{{languages}}"
}
```

A `url` that is a template alone (`"{{addonURL}}"`, naming a `text` field with `"format": "url"`) lets the
person paste a personal addon link.

### 2.3 `metadata`

| Property   | Type    | Required | Rules |
| ---------- | ------- | -------- | ----- |
| `provider` | string  | yes      | `anilist`, `kitsu`, `mal` or `tmdb`. |
| `key`      | string  | no       | `tmdb`: an API key. `mal`, `anilist`: a client ID. Not allowed for `kitsu`. Templates allowed. |
| `first`    | boolean | no       | `anilist`, `kitsu`, `mal`: put this provider first for manga and anime. Not allowed for `tmdb`. |

An item needs `key` or `first`. A `key` that renders empty is skipped, so an optional key never clears one
the person already has. Keys belong to the person: a package MUST take them from a field, never ship one.

For a metadata source of your own, publish a Stremio addon with `catalog` and `meta` resources and install
it as an `addon` item.

### 2.4 Icons

The client shows the first of these that loads:

1. the item's `icon`;
2. the addon manifest's `logo`, or for a `repository` with one id, that extension's icon, read from the URL
   being checked for reachable status (2.5);
3. `https://<host>/apple-touch-icon.png`, then `https://<host>/favicon.ico`, where host is the item URL's host
   (for `metadata`, the provider's own logo).

### 2.5 Reachable status

Before installing, the client checks each item and shows whether it's reachable:

- `repository`: the repository index loads (`index.min.json` or `versioning.json`).
- `addon`: the manifest loads. With `config`, the plain `url` is checked.
- `metadata`: no check.

While a `url` still has empty templates, the client checks `probe` instead, and without `probe` it checks
nothing until they are filled in. Give `probe` whenever `url` has templates, so people see the item is up
(and its icon) before they type anything.

An unreachable item can still be installed: the install fails cleanly if it's still down.

## 3. Fields

Fields are the setup questions. Package `fields` are shown first, on one page titled with the package name.
Then each item that is switched on and has `fields` gets its own page, titled with the item's title, in item
order. The last page installs.

Every field has a `type` and a `title` (1 to 40 characters). Every type except `link` has an `id`: 1 to 32
characters, a letter then letters, digits or `_`. Ids are unique across the whole package. `callback` is
reserved.

| Type     | Shows as | Value | Extra properties |
| -------- | -------- | ----- | ---------------- |
| `text`   | A text field | string | `required`, `default` (string), `format`: `url`, `email` or `number` |
| `secret` | A hidden text field | string | `required` |
| `toggle` | A switch | boolean | `default` (boolean, default `false`) |
| `choice` | A menu | string | `options` (required), `default` (one of the option values; default the first) |
| `multi`  | *(2)* A list where several options can be on | list of strings, in option order | `options` (required, 2 to 100), `default` (list of option values; default none), `separator` (1 to 8 characters; default `,`), `required` (at least one on) |
| `login`  | A sign-in button | string | `url` (required), `param`, `required` |
| `link`   | A row that opens a web page | none | `url` (required) |

Every field may have `when` (3.2), and every field except `link` may have `shared` (3.3).

`choice` and `multi` options are objects `{ "value": "en", "title": "English" }`, with unique values of 1 to 64
characters (`choice`: 2 to 50 of them). An option may also have `shared` (3.3): what it stands for when its field
is shared.

`format` sets the keyboard and checks the answer: `url` must be an `http` or `https` URL, `email` must
contain `@`, `number` must be digits.

A field with `required: true` must be filled in before the person can continue. `secret` has no
`default`, so a package never carries a secret.

### 3.1 `login`

`url` is an `https` page that signs the person in. It MUST contain `{{callback}}`, which the client
replaces with its own callback URL, percent-encoded. When sign-in finishes, the page redirects to that
callback with the token in the query or fragment, under the name in `param` (default `token`):

```
projectexia://package-login?token=abc123
```

The token is the field's value. Exia opens the page in the system's web sign-in sheet.

### 3.2 `when`

`when` shows a field only while other fields have certain values:

```json
{ "type": "secret", "id": "apiKey", "title": "API Key", "required": true, "when": { "plan": ["pro", "team"] } }
```

Each key names a `toggle`, `choice` or *(2)* `multi` field declared earlier in the same scope (the package
fields, then the item's own fields). The value is a boolean for a toggle, and a string or a list of strings for
a choice or a multi. A choice matches when its value is listed; a multi matches when any listed value is on.
Every key must match. A hidden field is not required, and its value is empty (`""`, `false` or no options on).

### 3.3 `shared`

Some answers belong to the person rather than to one package: their debrid service and key, their languages,
whether CAM and TS copies are hidden. A field with `shared` stands for one of Exia's own settings. Exia fills it in
from that setting, saves the answer back to it, and when several packages are set up together (7.1) asks it once
for all of them.

| `shared` | Field type | Exia setting | Option `shared` values |
| -------- | ---------- | ------------ | ---------------------- |
| `debrid.service` | `choice` | The debrid service | `none`, `realdebrid`, `torbox`, `alldebrid`, `premiumize`, `debridlink`, `offcloud`, `easydebrid`, `putio` |
| `debrid.<service>` | `secret` | That service's key, e.g. `debrid.realdebrid` | |
| `languages` | `multi` | Preferred languages | ISO 639-1 codes: `en`, `ja`, `es` |
| `hide-cam` | `toggle` | Hide CAM and TS copies | |

An option's `shared` defaults to its `value`, so an addon that calls Real-Debrid `realdebrid` needs nothing extra,
and one that calls "no debrid" `torrent` writes `{ "value": "torrent", "title": "None", "shared": "none" }`.
A package asks each shared setting at most once. A `shared` value Exia doesn't know makes a plain field. One
`secret` field per service, each with `when` on the service field, keeps every key in its own place:

```json
{ "type": "choice", "id": "debrid", "title": "Debrid Service", "shared": "debrid.service",
  "options": [{ "value": "none", "title": "None" }, { "value": "realdebrid", "title": "Real-Debrid" }, { "value": "torbox", "title": "TorBox" }] },
{ "type": "secret", "id": "realdebrid", "title": "Real-Debrid Key", "shared": "debrid.realdebrid", "required": true, "when": { "debrid": "realdebrid" } },
{ "type": "secret", "id": "torbox", "title": "TorBox Key", "shared": "debrid.torbox", "required": true, "when": { "debrid": "torbox" } }
```

### 3.4 Order

List fields from most used to least. Exia shows the first five visible fields of an item that aren't shared, and
the rest behind Show All. A required field is always shown.

## 4. Templates

`{{fieldId}}` in an item's `url`, `key` or a `config` string is replaced with that field's value. An item
can use the package fields and its own fields.

- In `url`, the value is percent-encoded like JavaScript's `encodeURIComponent`. A `url` that is one
  template alone is inserted as it is; that template must name a `text` field with `"format": "url"`.
- In `key` and `config`, it is inserted as it is.
- A `config` value that is exactly one template (`"{{hd}}"`) takes the field's type, so a toggle gives
  `true` or `false` and *(2)* a multi gives a list (joined with its `separator` in `pipe`).
- Booleans in text become `true` or `false`. *(2)* A multi in text becomes its values joined with its
  `separator`; in `url` each value is percent-encoded and the separator kept.

`{{callback}}` is only allowed in a `login` field's `url`.

## 5. Installing

1. The person opens the package: a link, a pasted URL, or the Install in Exia button (section 7).
2. The client shows the package: its icon, name, description and version, then every item with its icon,
   title, description, reachable status and a switch (none for `required` items).
3. The setup pages follow, as in section 3.
4. The client renders every item that is on, then fetches and checks all of them before saving anything.
   If one fails, nothing is installed and the failing item is named.
5. Items are added in order. An addon with the same id as one already installed replaces it in place.

The client remembers the package URL, which items were on, and the answers. Answers to `secret` and
`login` fields MUST be kept in secure storage, never with the other settings.

Opening an installed package fetches the latest `exia.json` and shows the same pages filled in. Saving
installs the new result and removes what the package installed before but no longer does. Uninstalling a
package removes the repositories, extensions and addons it added. Metadata settings stay.

## 6. Hosting

Serve `exia.json` over `https` with any JSON content type. GitHub Pages works. A client given a URL that
doesn't end in `.json` tries `<url>/exia.json`.

For testing, clients MAY also load a package over `http` from a private network address (`10.0.0.0/8`,
`172.16.0.0/12`, `192.168.0.0/16`, `*.local`), which is what `exia-package serve` uses. Packages you share
use `https`.

## 7. Install links

```
projectexia://add?url=<percent-encoded exia.json URL>
```

`exia://add?url=…` works too.

### 7.1 Several sources and a title

```
https://projectexia.com/open/add?url=<p1>&url=<p2>&title=<kind>:<provider>:<id>&name=<name>
```

`url` may repeat: the packages or sources to set up, in the order to try them. Exia asks one setup sheet for all
of them, with shared fields (3.3) asked once, keeps any that are already installed as they are, and puts them in
that order. Older apps read only the first `url`. `title` (`movie`, `tv`, `manga` or `book`, then a provider and
its id, such as `movie:com.linvo.cinemeta:tt2278388` or `manga:anilist:30642`) adds that title to the person's
Library after the install and opens it; `season` and `episode`, or `chapter`, open that episode or chapter.
`projectexia://add?…` takes the same query. On a device without Exia, the projectexia.com page shows how to get it.

### 7.2 The install page

Custom schemes are stripped from many sites (GitHub READMEs among them), so the Install in Exia button links to a
web page that opens the app:

```
https://tronschell.github.io/exia-protocol/install/?url=<percent-encoded exia.json URL>
```

The badges and a copy-paste snippet are in [`badges/`](badges/).

## 8. What a client checks

A package that fails any rule in this document MUST NOT be installed. The rules that JSON Schema can't
express are:

- field ids are unique across the package and `callback` isn't one of them;
- every template names a field in scope that isn't a `link`;
- `when` names an earlier `toggle` or `choice` in scope, with values it can take;
- a `choice` default is one of its options, and option values are unique;
- `ids` has no duplicates;
- a `metadata` item has `key` or `first`, and only where the provider allows it;
- *(2)* a `multi` default lists only its options, once each;
- *(2)* `$when` in `config` names fields the item can use, with values they can take;
- *(2)* `post` is there exactly when `encoding` is `post`; `pipe` config holds no objects;
- *(2)* a known `shared` value is on the right field type, at most once per package, and a `debrid.service`
  field's options stand for known services;
- `exia` is `2` when the package uses a `multi` field, `encoding` other than `sdk`, lists or objects in `config`,
  or `$when`.

The reference validator in [`src/`](src/) checks all of it.

## 9. Compatibility

- Adding an optional property, item type or field type that older clients can safely ignore keeps `exia`
  at `1`. Clients MUST ignore properties they don't know (section 1).
- Removing something, making it required, or changing what an existing property means raises `exia` to
  the next integer. Clients refuse packages with a higher `exia` than they support.
- A package's own updates keep its `id` and raise its `version`.
- Version 2 adds `multi`, encodings, nested config and `$when`, which version 1 clients can't read safely, so a
  package using them declares `exia: 2` and version 1 clients refuse it with an update message. `shared` and
  option `shared` are ignored safely, so a package that only adds them can stay at `1`.

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

