// Minimal macOS launcher for Bloodhound.app.
// Ensures artifact builds (whose precompiled Firefox binary embeds Name=Firefox)
// always pass --override <bundle>/Contents/Resources/override.ini so profiles live
// in ~/Library/Application Support/Bloodhound instead of colliding with Mozilla
// Firefox's TCC-protected ~/Library/Application Support/Firefox directory.

#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int has_override_arg(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--override") == 0 || strcmp(argv[i], "-override") == 0) {
            return 1;
        }
    }
    return 0;
}

int main(int argc, char **argv) {
    uint32_t raw_size = PATH_MAX;
    char raw_path[PATH_MAX];
    char resolved[PATH_MAX];

    if (_NSGetExecutablePath(raw_path, &raw_size) != 0) {
        fprintf(stderr, "bloodhound: failed to resolve executable path\n");
        return 1;
    }
    if (realpath(raw_path, resolved) == NULL) {
        snprintf(resolved, sizeof(resolved), "%s", raw_path);
    }

    char *slash = strrchr(resolved, '/');
    if (slash == NULL) {
        fprintf(stderr, "bloodhound: invalid executable path: %s\n", resolved);
        return 1;
    }
    *slash = '\0';

    char firefox_path[PATH_MAX];
    char override_path[PATH_MAX];
    if (snprintf(firefox_path, sizeof(firefox_path), "%s/firefox", resolved) >= (int)sizeof(firefox_path) ||
        snprintf(override_path, sizeof(override_path), "%s/../Resources/override.ini", resolved) >= (int)sizeof(override_path)) {
        fprintf(stderr, "bloodhound: bundle path too long\n");
        return 1;
    }

    int use_override = !has_override_arg(argc, argv) && access(override_path, R_OK) == 0;
    size_t extra = use_override ? 2 : 0;
    char **new_argv = (char **)calloc((size_t)argc + extra + 1, sizeof(char *));
    if (new_argv == NULL) {
        fprintf(stderr, "bloodhound: out of memory\n");
        return 1;
    }

    size_t out = 0;
    new_argv[out++] = firefox_path;
    if (use_override) {
        new_argv[out++] = "--override";
        new_argv[out++] = override_path;
    }
    for (int i = 1; i < argc; i++) {
        new_argv[out++] = argv[i];
    }
    new_argv[out] = NULL;

    execv(firefox_path, new_argv);
    perror("bloodhound: execv firefox failed");
    free(new_argv);
    return 127;
}
