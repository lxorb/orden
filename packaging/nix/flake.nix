{
  description = "Orden, a markdown editor with realtime inline preview";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      release = {
        pname = "orden";
        version = "0.23.4";
        tag = "v0.23.4";
        asset = "Orden";
      };

      debs = {
        x86_64-linux = {
          suffix = "x64";
          hash = "sha256-dkyWQXLmffjS0YeW/45ScXfi6BJ4k+5+YQbBLHiVTrM=";
        };
        aarch64-linux = {
          suffix = "arm64";
          hash = "sha256-eUdeYIeeE/c2Bp36nUmCkrb00UyM13Pp7fnOEUTxUB0=";
        };
      };

      stable = release // {
        hashes = builtins.mapAttrs (_: deb: deb.hash) debs;
      };
      edgePin =
        if builtins.pathExists ./edge.json then
          builtins.fromJSON (builtins.readFile ./edge.json)
        else
          null;

      opencodePin = builtins.fromJSON (builtins.readFile ./opencode.json);
      opencodeFor =
        pkgs:
        let
          platform =
            {
              x86_64-linux = "linux-x64-baseline";
              aarch64-linux = "linux-arm64";
            }
            .${pkgs.stdenv.hostPlatform.system};
        in
        pkgs.stdenv.mkDerivation {
          pname = "orden-opencode";
          inherit (opencodePin) version;
          src = pkgs.fetchurl {
            url = "https://registry.npmjs.org/opencode-${platform}/-/opencode-${platform}-${opencodePin.version}.tgz";
            hash = "sha512-${opencodePin.sha512.${platform}}";
          };
          dontConfigure = true;
          dontBuild = true;
          dontStrip = true;
          dontPatchELF = true;
          installPhase = ''
            install -Dm755 bin/opencode $out/bin/opencode
          '';
          postFixup = ''
            patchelf --set-interpreter ${pkgs.stdenv.cc.bintools.dynamicLinker} \
              ${pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isAarch64 "--page-size 65536"} \
              $out/bin/opencode
          '';
          meta = {
            description = "The OpenCode engine Orden pins, set up for Nix's loader";
            homepage = "https://opencode.ai";
            license = pkgs.lib.licenses.mit;
            sourceProvenance = [ pkgs.lib.sourceTypes.binaryNativeCode ];
          };
        };

      fromSource = {
        pname = "orden-source";
        version = "0.0.0-unstable";
      };

      systems = builtins.attrNames debs;
      forEach = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      workspace = self.sourceInfo.outPath;
      haveSources = builtins.pathExists "${workspace}/apps/desktop/src-tauri/Cargo.lock";

      gstPluginsFor =
        pkgs: with pkgs.gst_all_1; [
          gstreamer
          gst-plugins-base
          gst-plugins-good
          gst-plugins-bad
          gst-libav
        ];

      webkitInputsFor =
        pkgs:
        (with pkgs; [
          webkitgtk_4_1
          gtk3
          libsoup_3
          glib
          glib-networking
          cairo
          pango
          gdk-pixbuf
          dbus
          openssl
          xdotool
          stdenv.cc.cc.lib
        ])
        ++ gstPluginsFor pkgs;

      runtimeInputsFor =
        pkgs: with pkgs; [
          gtk4
          glib
          glib-networking
          cairo
          pango
          gdk-pixbuf
          dbus
          nss
          nspr
          atk
          at-spi2-atk
          at-spi2-core
          libdrm
          expat
          libxkbcommon
          libgbm
          alsa-lib
          cups
          libGL
          systemdLibs
          libxcb
          libx11
          libxcomposite
          libxdamage
          libxext
          libxfixes
          libxrandr
          libxshmfence
          stdenv.cc.cc.lib
        ];

      openedFor =
        pkgs: with pkgs; [
          libGL
          vulkan-loader
          systemdLibs
        ];

      cefFor =
        pkgs:
        let
          system = pkgs.stdenv.hostPlatform.system;
          arch =
            {
              x86_64-linux = "linux64";
              aarch64-linux = "linuxarm64";
            }
            .${system};
          sha1 =
            {
              x86_64-linux = "0adb813face4ca098f17210fe471b172c2bc1950";
              aarch64-linux = "a253f6ba3e790be18057f5d89533bac373cde19c";
            }
            .${system};
          cef =
            (pkgs.cef-binary.override {
              version = "156.0.31";
              gitRevision = "e603d97";
              chromiumVersion = "156.0.8078.100";
              srcHashes = {
                x86_64-linux = "sha256-psNFLEfzRPnxJccd/J2JZRSbrHyN8eI//YBEKijOG2I=";
                aarch64-linux = "sha256-bGiYpYoRczugl7W4UK/zgofQ3xfk2bkgnO/0froIfNM=";
              };
            }).overrideAttrs
              (old: {
                installPhase = pkgs.lib.concatStringsSep "\n" (
                  builtins.filter (
                    line: !(pkgs.lib.hasInfix "/libEGL.so" line || pkgs.lib.hasInfix "/libGLESv2.so" line)
                  ) (pkgs.lib.splitString "\n" old.installPhase)
                );
              });
          archive = builtins.toJSON {
            type = "minimal";
            name = "cef_binary_156.0.31+ge603d97+chromium-156.0.8078.100_${arch}_minimal.tar.bz2";
            inherit sha1;
          };
        in
        pkgs.runCommandCC "cef-distribution-156.0.31" { } ''
          mkdir -p $out
          for one in ${cef}/Release/* ${cef}/Resources/*; do
            ln -s "$one" "$out/$(basename "$one")"
          done
          for one in CMakeLists.txt cmake include libcef_dll; do
            ln -s "${cef}/$one" "$out/$one"
          done
          for angle in libEGL.so libGLESv2.so; do
            [ -e "$out/$angle" ] || cc -shared -o "$out/$angle" -x c /dev/null
          done
          echo '${archive}' > $out/archive.json
        '';

      mkRelease =
        channel: pkgs:
        let
          inherit (channel) pname version;
          inherit (debs.${pkgs.stdenv.hostPlatform.system}) suffix;
          hash = channel.hashes.${pkgs.stdenv.hostPlatform.system};
          edge = pname != "orden";
          onCef = nixpkgs.lib.versionOlder "0.16.0" version;
          gstPlugins = gstPluginsFor pkgs;
        in
        pkgs.stdenv.mkDerivation {
          inherit pname version;

          passthru.engine = if onCef then "cef" else "webkit";

          src = pkgs.fetchurl {
            url = "https://github.com/lxorb/orden/releases/download/${channel.tag}/${channel.asset}-${version}-linux-${suffix}.deb";
            inherit hash;
          };

          nativeBuildInputs = with pkgs; [
            dpkg
            autoPatchelfHook
            (if onCef then wrapGAppsHook4 else wrapGAppsHook3)
            makeShellWrapper
          ];

          buildInputs = if onCef then runtimeInputsFor pkgs else webkitInputsFor pkgs;
          runtimeDependencies = pkgs.lib.optionals onCef (openedFor pkgs);

          dontConfigure = true;
          dontBuild = true;
          dontStrip = onCef;

          installPhase = ''
            runHook preInstall
          ''
          + (
            if onCef then
              ''
                install -d $out/libexec
                cp -r usr/share/Orden $out/libexec/${pname}
                rm -f $out/libexec/${pname}/chrome-sandbox
              ''
            else
              ''
                install -Dm755 usr/bin/orden $out/libexec/${pname}/orden
              ''
          )
          + ''
            install -d $out/share/applications
            substitute ${./orden.desktop} $out/share/applications/${pname}.desktop \
              --replace-fail 'Name=Orden' 'Name=${if edge then "Orden Unstable" else "Orden"}' \
              --replace-fail 'Exec=orden' 'Exec=${pname}' \
              --replace-fail 'Icon=orden' 'Icon=${pname}' \
              --replace-fail 'StartupWMClass=orden' 'StartupWMClass=${pname}'
            for size in 32 128; do
              install -Dm644 usr/share/icons/hicolor/"$size"x"$size"/apps/orden.png \
                $out/share/icons/hicolor/"$size"x"$size"/apps/${pname}.png
            done
            install -Dm644 usr/share/icons/hicolor/256x256@2/apps/orden.png \
              $out/share/icons/hicolor/256x256/apps/${pname}.png
            runHook postInstall
          '';

          dontWrapGApps = true;
          dontAutoPatchelf = onCef;
          postFixup =
            pkgs.lib.optionalString onCef ''
              autoPatchelf $out
              for one in $out/libexec/${pname}/*.so $out/libexec/${pname}/*.so.*; do
                [ -f "$one" ] && [ ! -L "$one" ] || continue
                patchelf --add-rpath ${pkgs.lib.makeLibraryPath (openedFor pkgs)} "$one"
              done
            ''
            + ''
            makeShellWrapper $out/libexec/${pname}/orden $out/bin/${pname} \
              "''${gappsWrapperArgs[@]}" \
              --inherit-argv0 \
              --suffix PATH : ${pkgs.lib.makeBinPath [ pkgs.xdg-utils ]} \
          ''
          + pkgs.lib.optionalString onCef ''
            --set ORDEN_OPENCODE_BIN ${opencodeFor pkgs}/bin/opencode \
            --run '. ${./userns.sh}'
          ''
          + pkgs.lib.optionalString (!onCef) ''
            --set GST_PLUGIN_SYSTEM_PATH_1_0 ${
              pkgs.lib.makeSearchPathOutput "lib" "lib/gstreamer-1.0" gstPlugins
            } \
            --unset GST_PLUGIN_PATH \
            --unset GST_PLUGIN_PATH_1_0 \
            --run 'export GST_REGISTRY_1_0="''${XDG_CACHE_HOME:-$HOME/.cache}/${pname}/gstreamer-registry-${pkgs.stdenv.hostPlatform.system}.bin"' \
            --run 'if [ -z "''${WEBKIT_DISABLE_DMABUF_RENDERER+set}" ] && [ -e /proc/driver/nvidia/version ]; then export WEBKIT_DISABLE_DMABUF_RENDERER=1; fi'
          '';

          meta = {
            description = "Markdown editor with realtime inline preview${pkgs.lib.optionalString edge ", the latest build of unstable"}";
            homepage = "https://orden.so";
            downloadPage = "https://github.com/lxorb/orden/releases";
            changelog = "https://github.com/lxorb/orden/releases/tag/${channel.tag}";
            license = pkgs.lib.licenses.agpl3Only;
            mainProgram = pname;
            platforms = systems;
            sourceProvenance = [ pkgs.lib.sourceTypes.binaryNativeCode ];
          };
        };

      mkEdge =
        pkgs:
        if edgePin != null then
          mkRelease (edgePin // { pname = "orden-unstable"; }) pkgs
        else
          pkgs.stdenvNoCC.mkDerivation {
            pname = "orden-unstable";
            version = "0";
            buildCommand = ''
              echo "orden-unstable installs the edge pinned in edge.json, and this branch has none:" >&2
              echo "  nix profile install 'github:lxorb/orden/unstable?dir=packaging/nix#orden-unstable'" >&2
              exit 1
            '';
            meta = {
              mainProgram = "orden-unstable";
              platforms = systems;
            };
          };

      mkSource =
        pkgs:
        let
          lib = pkgs.lib;
          inherit (fromSource) pname version;
          cef = cefFor pkgs;
        in
        if !haveSources then
          pkgs.stdenvNoCC.mkDerivation {
            inherit pname version;
            buildCommand = ''
              echo "${pname} compiles the repository's own sources, and this flake was" >&2
              echo "fetched without them: packaging/nix was copied on its own." >&2
              echo "Name the repository instead, so Nix fetches the workspace with it:" >&2
              echo "  nix build 'github:lxorb/orden/unstable?dir=packaging/nix#${pname}'" >&2
              echo "  nix build '.?dir=packaging/nix#${pname}'   # from a checkout" >&2
              exit 1
            '';
            meta = {
              description = "Orden compiled from the sources beside this flake";
              homepage = "https://orden.so";
              license = lib.licenses.agpl3Only;
              mainProgram = pname;
              platforms = systems;
            };
          }
        else
          pkgs.rustPlatform.buildRustPackage {
            inherit pname version;
            TAURI_CONFIG = builtins.toJSON { inherit version; };
            src = workspace;
            cargoRoot = "apps/desktop/src-tauri";
            buildAndTestSubdir = "apps/desktop/src-tauri";
            doCheck = false;
            CARGO_PROFILE_RELEASE_LTO = "thin";
            CARGO_PROFILE_RELEASE_CODEGEN_UNITS = "16";
            cargoLock.lockFile = "${workspace}/apps/desktop/src-tauri/linux/Cargo.lock";
            postPatch = ''
              cp apps/desktop/src-tauri/linux/Cargo.toml apps/desktop/src-tauri/Cargo.toml
              cp apps/desktop/src-tauri/linux/Cargo.lock apps/desktop/src-tauri/Cargo.lock
            '';
            CEF_PATH = cef;

            nativeBuildInputs = with pkgs; [
              pkg-config
              cmake
              nodejs_24
              pnpm_10
              pnpmConfigHook
              autoPatchelfHook
              wrapGAppsHook4
              makeWrapper
            ];
            dontUseCmakeConfigure = true;
            runtimeDependencies = openedFor pkgs;
            dontStrip = true;

            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit pname version;
              src = workspace;
              pnpm = pkgs.pnpm_10;
              fetcherVersion = 4;
              hash = "sha256-yOi7wQw/tu+4JdxHUIQnJ4aFDG6U39JQvFWAunLg/Vw=";
            };

            buildInputs = runtimeInputsFor pkgs ++ [ pkgs.sqlite ];

            preBuild = ''
              pnpm --filter @orden/desktop build
            '';

            postInstall = ''
              install -Dm755 $out/bin/orden $out/libexec/${pname}/orden
              rm $out/bin/orden
              rm -f $out/bin/chrome-sandbox $out/bin/orden-shell
              rm -rf $out/lib
              for one in ${cef}/*; do
                case "$(basename "$one")" in
                  CMakeLists.txt | cmake | include | libcef_dll | archive.json | chrome-sandbox) ;;
                  *) cp -rL "$one" $out/libexec/${pname}/ ;;
                esac
              done
              install -Dm644 ${./orden.desktop} $out/share/applications/${pname}.desktop
              substitute ${./orden.desktop} $out/share/applications/${pname}.desktop \
                --replace-fail 'Name=Orden' 'Name=Orden Source' \
                --replace-fail 'Exec=orden' 'Exec=${pname}' \
                --replace-fail 'Icon=orden' 'Icon=${pname}' \
                --replace-fail 'StartupWMClass=orden' 'StartupWMClass=${pname}'
              for size in 32 128; do
                install -Dm644 ${workspace}/apps/desktop/src-tauri/icons/"$size"x"$size".png \
                  $out/share/icons/hicolor/"$size"x"$size"/apps/${pname}.png
              done
              install -Dm644 ${workspace}/apps/desktop/src-tauri/icons/128x128@2x.png \
                $out/share/icons/hicolor/256x256/apps/${pname}.png
            '';

            dontWrapGApps = true;
            postFixup = ''
              makeWrapper $out/libexec/${pname}/orden $out/bin/${pname} \
                --inherit-argv0 \
                ''${gappsWrapperArgs[@]} \
                --prefix PATH : ${lib.makeBinPath [ pkgs.xdg-utils ]} \
                --set ORDEN_OPENCODE_BIN ${opencodeFor pkgs}/bin/opencode
            '';

            meta = {
              description = "Orden compiled from the sources beside this flake";
              homepage = "https://orden.so";
              downloadPage = "https://github.com/lxorb/orden/tree/unstable/packaging/nix";
              license = lib.licenses.agpl3Only;
              mainProgram = pname;
              platforms = systems;
              sourceProvenance = [ lib.sourceTypes.fromSource ];
            };
          };
    in
    {
      packages = forEach (
        pkgs:
        let
          orden = mkRelease stable pkgs;
        in
        {
          inherit orden;
          default = orden;
          orden-unstable = mkEdge pkgs;
          ${fromSource.pname} = mkSource pkgs;
        }
      );

      overlays.default = final: _prev: {
        orden = mkRelease stable final;
        orden-unstable = mkEdge final;
        ${fromSource.pname} = mkSource final;
      };

      homeManagerModules.default =
        {
          config,
          lib,
          pkgs,
          ...
        }:
        let
          cfg = config.programs.orden;
          inherit (lib) mkOption types;
          system = pkgs.stdenv.hostPlatform.system;
          folder = "so.orden.Orden";
          isId = id: builtins.stringLength id <= 39 && builtins.match "[a-z0-9][a-z0-9-]*" id != null;
          stylesheet = types.either types.lines types.path;
          file = value: if builtins.isString value then { text = value; } else { source = value; };
        in
        {
          options.programs.orden = {
            enable = lib.mkEnableOption "Orden, a markdown editor with realtime inline preview";

            package = mkOption {
              type = types.package;
              default =
                self.packages.${system}.default
                  or (throw "Orden's flake has packages for ${lib.concatStringsSep " and " systems} only, not ${system}");
              defaultText = lib.literalExpression "orden.packages.\${pkgs.stdenv.hostPlatform.system}.default";
              example = lib.literalExpression "orden.packages.\${pkgs.stdenv.hostPlatform.system}.orden-unstable";
              description = "The Orden to install: this flake's release by default.";
            };

            themes = mkOption {
              type = types.attrsOf stylesheet;
              default = { };
              example = lib.literalExpression "{ paper = ./paper.css; }";
              description = ''
                Theme stylesheets, each written to themes/<name>.css in Orden's
                settings folder and offered in Settings by that name, capitalised. A name is
                lower-case letters, digits and hyphens. Themes installed from inside
                the app go into the same folder and stay the app's.
              '';
            };

            customCss = mkOption {
              type = types.nullOr stylesheet;
              default = null;
              example = "body { font-size: 18px; }";
              description = ''
                custom.css, applied on top of whichever theme is active. Null leaves
                the file to the app, which starts it with a comment and nothing else.
              '';
            };

            snippets = mkOption {
              type = types.nullOr (types.attrsOf types.str);
              default = null;
              example = {
                todo = "- [ ] ";
              };
              description = ''
                snippets.json: abbreviations the editor completes while typing, each
                to the text it inserts. Null leaves the file to the app, which starts
                it with a couple of examples.
              '';
            };
          };

          config = lib.mkIf cfg.enable {
            assertions = [
              {
                assertion = pkgs.stdenv.hostPlatform.isLinux;
                message = "programs.orden: this flake packages Orden for Linux only.";
              }
            ]
            ++ map (name: {
              assertion = isId name;
              message = "programs.orden.themes.${name}: not a name Orden takes for a theme (lower-case letters, digits and hyphens, at most 39).";
            }) (builtins.attrNames cfg.themes);

            home.packages = [ cfg.package ];

            xdg.configFile =
              lib.mapAttrs' (name: css: lib.nameValuePair "${folder}/themes/${name}.css" (file css)) cfg.themes
              // lib.optionalAttrs (cfg.customCss != null) { "${folder}/custom.css" = file cfg.customCss; }
              // lib.optionalAttrs (cfg.snippets != null) {
                "${folder}/snippets.json".text = builtins.toJSON cfg.snippets;
              };
          };
        };

      apps = forEach (pkgs: {
        default = {
          type = "app";
          program = pkgs.lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.default;
          meta.description = "Orden, a markdown editor with realtime inline preview";
        };
        orden-unstable = {
          type = "app";
          program = pkgs.lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.orden-unstable;
          meta.description = "Orden, the latest build of unstable";
        };
        ${fromSource.pname} = {
          type = "app";
          program = pkgs.lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.${fromSource.pname};
          meta.description = "Orden compiled from the sources beside this flake";
        };
      });
    };
}
