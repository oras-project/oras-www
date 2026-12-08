[![Netlify Status](https://api.netlify.com/api/v1/badges/db61db6e-a953-4b02-b5fb-7f04f018b9d8/deploy-status)](https://app.netlify.com/sites/oras-project/deploys)

# ORAS Documentation

Source for ORAS website and documentation

<p align="left">
<a href="https://oras.land/"><img src="https://oras.land/img/oras.svg" alt="banner" width="100px"></a>
</p>

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

[This website](https://oras.land/) is built using [Docusaurus 2](https://v2.docusaurus.io/). Pages and components are built in JavaScript, and styles are written in vanilla CSS.

<div align="center">
  <a href="https://oras.land/">
    <img src=".github/preview.png" width="400" />
  </a>
</div>
<div align="center">
  <a href="https://oras.land/">
    oras.land
  </a>
</div>

# Development

## Development Setup

You can use your favorite IDE or cloud development environment (CDE) for contributing. Simply:

- clone the repository
- install the dependencies
- run `npm start`

Then you can start contributing straight away.

## System Requirements

- [Node.js v24.x](https://nodejs.org/en/download/) and above

## Installation

```script
npm install
```

## Local development

```script
npm run start
```

This command starts a local development server and open up a browser window.
Most changes are reflected live without having to restart the server.
The site will be available at http://localhost:3000/

## Build for production

```script
npm run build
```

This command generates static content into the `build` directory and can be
served using any static contents hosting service. For that purpose, you can also
use:

```script
npm run serve
```

## Generated Command Pages

Do not manually modify files in `versioned_docs/version-*/commands/` because they are generated from the command help text.
If there are changes needed in the command documentation, make fixes to the command help text.
The build does not regenerate these files.
When `versions.json` or `versions-map` changes, run `make refresh-commands` (or `npm run refresh-commands`) and commit the regenerated files under `versioned_docs/version-*/commands/`.
If any of the files are out of date, they will show up as modified.
See [`tools/genclidoc/README.md`](tools/genclidoc/README.md) for more details, including how to add a preview version and promote it to GA.

## Code of Conduct

This project has adopted the [CNCF Code of Conduct](https://github.com/cncf/foundation/blob/master/code-of-conduct.md). See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for further details.

## Contributions

Thank you for considering to contribute to the project, We appreciate your time and effort. Checkout the [Contribution Guide](https://oras.land/docs/community/contributing_guide) to know more about contributing.
