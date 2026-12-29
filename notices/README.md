# Runtime components

Counterfoil itself has no npm package dependencies. The Docker build uses the [official Node image](https://hub.docker.com/_/node) pinned by digest in the Dockerfile. The delivered image contains the app and a small set of unchanged runtime files. It carries no package manager or shell.

- [Node.js 24.24.0](https://github.com/nodejs/node/tree/v24.24.0) includes third-party components. See [Node-LICENSE.txt](Node-LICENSE.txt) and the [Docker image authors’ notice](docker-node-LICENSE.txt).
- [musl 1.2.6](https://musl.libc.org/releases/musl-1.2.6.tar.gz) supplies the runtime loader. See [musl-COPYRIGHT.txt](musl-COPYRIGHT.txt).
- GCC 15.2 runtime libraries include libstdc++, libgcc and libatomic. See [GPL version 3](GCC-COPYING3.txt) and the [GCC Runtime Library Exception](GCC-COPYING.RUNTIME.txt). The upstream sources are available from [GNU](https://ftp.gnu.org/gnu/gcc/gcc-15.2.0/) and the Alpine build recipes and distribution patches from [Alpine Linux](https://gitlab.alpinelinux.org/alpine/aports/-/tree/3.25-stable/main/gcc).
- The installation templates are original packaging for Counterfoil. Their MIT license is in the separate solohost directory.

The installed app uses Node’s bundled trust roots when reading the public Mainnet API. The company names and trademarks belong to their respective owners.
