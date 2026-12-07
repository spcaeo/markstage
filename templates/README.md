# Markstage templates

A template is a whole site, ready to run, with Markstage already set up: a look, page types, sections, article
parts, calls to action and the search set-up. You make a site from it, change a few settings and write your own
pages.

Like Markstage itself, the templates are **source-available under the Elastic License 2.0, free to self-host**.

| Template | For |
| --- | --- |
| [`company/`](company/) | A company site: landing pages built from sections, a blog in topics, calls to action that open one booking dialog, an exit popup, animations, and a copy of every page per country or language |

### The company template

| | | |
| --- | --- | --- |
| <img src="company/screenshots/home.jpg" alt="The demo home page: a headline, two buttons, trust lines, a drawn picture of a work board and a row of made-up client names." width="100%"><br>The home page | <img src="company/screenshots/article.jpg" alt="An article page with a list of its sections in a side column, the author, the date, the reading time and a cover picture." width="100%"><br>An article | <img src="company/screenshots/editor-page.jpg" alt="The Markstage editor on the home page: its sections listed by name on the left, the real page on the right." width="100%"><br>The same page in Markstage |

More pictures, and what is in it: [company/README.md](company/README.md).

## Start a site from a template

From a clone of Markstage:

```sh
node markstage/scripts/create-site.mjs my-site --template company
cd my-site && npm run dev
```

The script copies the template, puts Markstage's packages in the new site, installs it and makes the first commit,
as it does for the starter ([docs/STARTER.md](../docs/STARTER.md)). Then follow the template's own README: it says
which few things to change first.

## Look at a template without making a site

Inside the clone, with its packages installed (`npm install` at the repo root):

```sh
cd templates/company
npm run dev
```

The site is at http://127.0.0.1:18241/ and the editor at http://127.0.0.1:18241/markstage/.
