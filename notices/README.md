# Runtime components

Counterfoil itself has no npm package dependencies. The Docker build uses the [official Node image](https://hub.docker.com/_/node) pinned by digest in the Dockerfile. The delivered image contains the app and a small set of unchanged runtime files. It carries no package manager or shell.

- [Node.js 24.24.0](https://github.com/nodejs/node/tree/v24.24.0) includes third-party components. See [Node-LICENSE.txt](Node-LICENSE.txt) and the [Docker image authors’ notice](docker-node-LICENSE.txt).
- [musl 1.2.6](https://musl.libc.org/releases/musl-1.2.6.tar.gz) supplies the runtime loader. See [musl-COPYRIGHT.txt](musl-COPYRIGHT.txt).
- GCC 15.2 runtime libraries include libstdc++, libgcc and libatomic. See [GPL version 3](GCC-COPYING3.txt) and the [GCC Runtime Library Exception](GCC-COPYING.RUNTIME.txt). The upstream sources are available from [GNU](https://ftp.gnu.org/gnu/gcc/gcc-15.2.0/) and the Alpine build recipes and distribution patches from [Alpine Linux](https://gitlab.alpinelinux.org/alpine/aports/-/tree/3.25-stable/main/gcc).
- The installation templates are original packaging for Counterfoil. Their MIT license is in the separate solohost directory.

The installed app uses Node’s bundled trust roots when reading the public Mainnet API. The company names and trademarks belong to their respective owners.

## Local typefaces

Counterfoil serves the original Latin WOFF2 files from its own installation. Each typeface is distributed under the SIL Open Font License 1.1. The linked license files contain the full copyright and license notices.

| Typeface | File in public/type | Fontsource package | Copyright and license |
| --- | --- | --- | --- |
| Manrope | manrope-latin-wght-normal.woff2 | [@fontsource-variable/manrope 6.0.0](https://www.npmjs.com/package/@fontsource-variable/manrope/v/6.0.0) | [2018 The Manrope Project Authors](Manrope-OFL.txt) |
| Fraunces | fraunces-latin-wght-normal.woff2 | [@fontsource-variable/fraunces 6.0.2](https://www.npmjs.com/package/@fontsource-variable/fraunces/v/6.0.2) | [2018 The Fraunces Project Authors](Fraunces-OFL.txt) |
| IBM Plex Mono Medium | ibm-plex-mono-latin-500-normal.woff2 | [@fontsource/ibm-plex-mono 6.0.1](https://www.npmjs.com/package/@fontsource/ibm-plex-mono/v/6.0.1) | [2017 IBM Corp., reserved font name “Plex”](IBMPlexMono-OFL.txt) |
