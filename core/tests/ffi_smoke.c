#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef uint32_t (*fn_abi_version)(void);
typedef uint64_t (*fn_init)(const char *profile_dir);
typedef void (*fn_destroy)(uint64_t handle);
typedef int32_t (*fn_state_save)(uint64_t handle);
typedef int32_t (*fn_workspace_create)(
    uint64_t handle,
    const char *name,
    const char *icon,
    const char *color,
    uint32_t user_context_id,
    uint64_t *out_id
);
typedef int32_t (*fn_workspace_set_container)(
    uint64_t handle,
    uint64_t workspace_id,
    uint32_t user_context_id
);
typedef char *(*fn_workspace_list_json)(uint64_t handle);
typedef char *(*fn_workspace_switch_json)(
    uint64_t handle,
    uint64_t window_id,
    uint64_t workspace_id
);
typedef int32_t (*fn_tab_upsert)(
    uint64_t handle,
    uint64_t window_id,
    uint64_t workspace_id,
    uint32_t user_context_id,
    const char *key,
    const char *title,
    const char *url,
    uint64_t now_ms,
    uint32_t flags_bitmask
);
typedef int32_t (*fn_tab_close)(uint64_t handle, const char *key);
typedef int32_t (*fn_essential_set)(
    uint64_t handle,
    const char *key,
    const char *title,
    const char *url,
    uint32_t user_context_id,
    uint32_t enabled
);
typedef char *(*fn_essential_list_json)(uint64_t handle);
typedef int32_t (*fn_folder_create)(
    uint64_t handle,
    uint64_t workspace_id,
    const char *name,
    uint64_t *out_id
);
typedef int32_t (*fn_folder_rename)(
    uint64_t handle,
    uint64_t folder_id,
    const char *name
);
typedef int32_t (*fn_folder_set_collapsed)(
    uint64_t handle,
    uint64_t folder_id,
    uint32_t collapsed
);
typedef int32_t (*fn_folder_delete)(uint64_t handle, uint64_t folder_id);
typedef char *(*fn_folder_list_json)(uint64_t handle, uint64_t workspace_id);
typedef int32_t (*fn_tab_set_folder)(
    uint64_t handle,
    const char *key,
    uint64_t folder_id
);
typedef char *(*fn_tab_folders_json)(uint64_t handle, uint64_t workspace_id);
typedef int32_t (*fn_split_mutate)(
    uint64_t handle,
    uint64_t window_id,
    uint64_t workspace_id,
    const char *op_json
);
typedef char *(*fn_suspender_poll_json)(
    uint64_t handle,
    uint64_t now_ms,
    uint64_t normal_ms,
    uint64_t warn_ms,
    uint64_t critical_ms
);
typedef char *(*fn_search_json)(uint64_t handle, const char *query, uint64_t limit);
typedef void (*fn_str_free)(char *ptr);
typedef int32_t (*fn_last_trap_code)(void);

static int g_failures = 0;

#define CHECK(cond, msg)                                                       \
    do {                                                                       \
        if (!(cond)) {                                                         \
            fprintf(stderr, "FAIL: %s (line %d)\n", (msg), __LINE__);          \
            g_failures++;                                                      \
        }                                                                      \
    } while (0)

#define LOAD_SYM(lib, var, type, name)                                         \
    do {                                                                       \
        dlerror();                                                             \
        void *raw = dlsym((lib), (name));                                      \
        const char *err = dlerror();                                           \
        if (err != NULL || raw == NULL) {                                      \
            fprintf(stderr, "FAIL: missing symbol %s (%s)\n", (name),          \
                    err ? err : "null");                                       \
            dlclose((lib));                                                    \
            return 1;                                                          \
        }                                                                      \
        (var) = (type)raw;                                                     \
    } while (0)

static int write_corrupt_snapshot(const char *dir) {
    char path[512];
    int n = snprintf(path, sizeof(path), "%s/bloodhound-state.bin", dir);
    if (n <= 0 || (size_t)n >= sizeof(path)) {
        return -1;
    }
    FILE *fp = fopen(path, "wb");
    if (!fp) {
        return -1;
    }
    const char garbage[] = "CORRUPT_SNAPSHOT_DATA";
    size_t wrote = fwrite(garbage, 1, sizeof(garbage) - 1, fp);
    fclose(fp);
    return wrote == sizeof(garbage) - 1 ? 0 : -1;
}

static void cleanup_dir(const char *dir) {
    char path[512];
    if (snprintf(path, sizeof(path), "%s/bloodhound-state.bin", dir) > 0) {
        unlink(path);
    }
    if (snprintf(path, sizeof(path), "%s/bloodhound-state.bin.tmp", dir) > 0) {
        unlink(path);
    }
    rmdir(dir);
}

int main(int argc, char **argv) {
    const char *dylib_path = argc > 1 ? argv[1] : "build/libbloodhound.dylib";
    void *lib = dlopen(dylib_path, RTLD_NOW);
    if (!lib) {
        fprintf(stderr, "FAIL: dlopen(%s): %s\n", dylib_path, dlerror());
        return 1;
    }

    fn_abi_version bh_abi_version;
    fn_init bh_init;
    fn_destroy bh_destroy;
    fn_state_save bh_state_save;
    fn_workspace_create bh_workspace_create;
    fn_workspace_set_container bh_workspace_set_container;
    fn_workspace_list_json bh_workspace_list_json;
    fn_workspace_switch_json bh_workspace_switch_json;
    fn_tab_upsert bh_tab_upsert;
    fn_tab_close bh_tab_close;
    fn_essential_set bh_essential_set;
    fn_essential_list_json bh_essential_list_json;
    fn_folder_create bh_folder_create;
    fn_folder_rename bh_folder_rename;
    fn_folder_set_collapsed bh_folder_set_collapsed;
    fn_folder_delete bh_folder_delete;
    fn_folder_list_json bh_folder_list_json;
    fn_tab_set_folder bh_tab_set_folder;
    fn_tab_folders_json bh_tab_folders_json;
    fn_split_mutate bh_split_mutate;
    fn_suspender_poll_json bh_suspender_poll_json;
    fn_search_json bh_search_json;
    fn_str_free bh_str_free;
    fn_last_trap_code blood_last_trap_code;

    LOAD_SYM(lib, bh_abi_version, fn_abi_version, "bh_abi_version");
    LOAD_SYM(lib, bh_init, fn_init, "bh_init");
    LOAD_SYM(lib, bh_destroy, fn_destroy, "bh_destroy");
    LOAD_SYM(lib, bh_state_save, fn_state_save, "bh_state_save");
    LOAD_SYM(lib, bh_workspace_create, fn_workspace_create, "bh_workspace_create");
    LOAD_SYM(lib, bh_workspace_set_container, fn_workspace_set_container, "bh_workspace_set_container");
    LOAD_SYM(lib, bh_workspace_list_json, fn_workspace_list_json, "bh_workspace_list_json");
    LOAD_SYM(lib, bh_workspace_switch_json, fn_workspace_switch_json, "bh_workspace_switch_json");
    LOAD_SYM(lib, bh_tab_upsert, fn_tab_upsert, "bh_tab_upsert");
    LOAD_SYM(lib, bh_tab_close, fn_tab_close, "bh_tab_close");
    LOAD_SYM(lib, bh_essential_set, fn_essential_set, "bh_essential_set");
    LOAD_SYM(lib, bh_essential_list_json, fn_essential_list_json, "bh_essential_list_json");
    LOAD_SYM(lib, bh_folder_create, fn_folder_create, "bh_folder_create");
    LOAD_SYM(lib, bh_folder_rename, fn_folder_rename, "bh_folder_rename");
    LOAD_SYM(lib, bh_folder_set_collapsed, fn_folder_set_collapsed, "bh_folder_set_collapsed");
    LOAD_SYM(lib, bh_folder_delete, fn_folder_delete, "bh_folder_delete");
    LOAD_SYM(lib, bh_folder_list_json, fn_folder_list_json, "bh_folder_list_json");
    LOAD_SYM(lib, bh_tab_set_folder, fn_tab_set_folder, "bh_tab_set_folder");
    LOAD_SYM(lib, bh_tab_folders_json, fn_tab_folders_json, "bh_tab_folders_json");
    LOAD_SYM(lib, bh_split_mutate, fn_split_mutate, "bh_split_mutate");
    LOAD_SYM(lib, bh_suspender_poll_json, fn_suspender_poll_json, "bh_suspender_poll_json");
    LOAD_SYM(lib, bh_search_json, fn_search_json, "bh_search_json");
    LOAD_SYM(lib, bh_str_free, fn_str_free, "bh_str_free");
    LOAD_SYM(lib, blood_last_trap_code, fn_last_trap_code, "blood_last_trap_code");

    /* ABI version */
    CHECK(bh_abi_version() == 1, "bh_abi_version() == 1");

    /* Null & invalid-handle guards */
    bh_str_free(NULL);
    bh_destroy(0);
    bh_destroy(999999);
    CHECK(bh_init(NULL) == 0, "bh_init(NULL) == 0");
    CHECK(bh_init("") == 0, "bh_init(\"\") == 0");
    CHECK(bh_state_save(0) < 0, "bh_state_save(0) < 0");
    CHECK(bh_workspace_list_json(0) == NULL, "bh_workspace_list_json(0) == NULL");
    CHECK(bh_workspace_switch_json(0, 1, 1) == NULL, "bh_workspace_switch_json(0) == NULL");
    CHECK(bh_suspender_poll_json(0, 1000, 100, 50, 10) == NULL, "bh_suspender_poll_json(0) == NULL");
    CHECK(bh_search_json(0, "a", 5) == NULL, "bh_search_json(0) == NULL");
    CHECK(bh_tab_close(0, "k") < 0, "bh_tab_close(0) < 0");
    CHECK(bh_essential_set(0, "k", "t", "u", 0, 1) < 0, "bh_essential_set(0) < 0");
    CHECK(bh_split_mutate(0, 1, 1, "{}") < 0, "bh_split_mutate(0) < 0");

    uint64_t dummy_id = 0;
    CHECK(bh_workspace_create(0, "X", "", "", 0, &dummy_id) < 0, "bh_workspace_create(0) < 0");
    CHECK(bh_workspace_set_container(0, 1, 9) < 0, "bh_workspace_set_container(0) < 0");
    CHECK(bh_essential_list_json(0) == NULL, "bh_essential_list_json(0) == NULL");
    CHECK(bh_folder_create(0, 1, "F", &dummy_id) < 0, "bh_folder_create(0) < 0");
    CHECK(bh_folder_rename(0, 1, "F") < 0, "bh_folder_rename(0) < 0");
    CHECK(bh_folder_set_collapsed(0, 1, 1) < 0, "bh_folder_set_collapsed(0) < 0");
    CHECK(bh_folder_delete(0, 1) < 0, "bh_folder_delete(0) < 0");
    CHECK(bh_folder_list_json(0, 0) == NULL, "bh_folder_list_json(0) == NULL");
    CHECK(bh_tab_set_folder(0, "k", 1) < 0, "bh_tab_set_folder(0) < 0");
    CHECK(bh_tab_folders_json(0, 1) == NULL, "bh_tab_folders_json(0) == NULL");

    /* Fresh temp directory */
    char dir_tmpl[] = "/tmp/bh_ffi_smoke_XXXXXX";
    char *tmpdir = mkdtemp(dir_tmpl);
    if (!tmpdir) {
        fprintf(stderr, "FAIL: mkdtemp failed\n");
        dlclose(lib);
        return 1;
    }

    uint64_t h = bh_init(tmpdir);
    CHECK(h != 0, "bh_init(tmpdir) != 0");

    /* Null argument guards with live handle */
    CHECK(bh_workspace_create(h, NULL, "", "", 0, &dummy_id) < 0, "ws create NULL name");
    CHECK(bh_workspace_create(h, "Bad", NULL, "", 0, &dummy_id) < 0, "ws create NULL icon");
    CHECK(bh_workspace_create(h, "Bad", "", NULL, 0, &dummy_id) < 0, "ws create NULL color");
    CHECK(bh_workspace_create(h, "Bad", "", "", 0, NULL) < 0, "ws create NULL out_id");
    CHECK(bh_tab_upsert(h, 1, 1, 0, NULL, "T", "https://e", 1, 0) < 0, "tab_upsert NULL key");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "k", NULL, "https://e", 1, 0) < 0, "tab_upsert NULL title");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "k", "T", NULL, 1, 0) < 0, "tab_upsert NULL url");
    CHECK(bh_tab_close(h, NULL) < 0, "tab_close NULL key");
    CHECK(bh_essential_set(h, NULL, "T", "https://e", 0, 1) < 0, "essential_set NULL key");
    CHECK(bh_essential_set(h, "k", NULL, "https://e", 0, 1) < 0, "essential_set NULL title");
    CHECK(bh_essential_set(h, "k", "T", NULL, 0, 1) < 0, "essential_set NULL url");
    CHECK(bh_split_mutate(h, 1, 1, NULL) < 0, "split_mutate NULL op_json");
    CHECK(bh_split_mutate(h, 1, 1, "{bad") == -9, "split_mutate malformed json");
    CHECK(bh_split_mutate(h, 1, 1, "{\"op\":\"nope\"}") == -9, "split_mutate unknown op");
    CHECK(bh_search_json(h, NULL, 5) == NULL, "search_json NULL query");
    const char bad_utf8[] = { (char)0xff, (char)0xfe, 0 };
    CHECK(bh_init(bad_utf8) == 0, "bh_init invalid UTF-8 == 0");
    CHECK(bh_tab_upsert(h, 1, 1, 0, bad_utf8, "T", "https://e", 1, 0) == -3,
          "tab_upsert invalid UTF-8 == -3");
    CHECK(bh_search_json(h, bad_utf8, 5) == NULL, "search_json invalid UTF-8 == NULL");
    CHECK(bh_folder_create(h, 1, NULL, &dummy_id) < 0, "folder_create NULL name");
    CHECK(bh_folder_create(h, 1, "F", NULL) < 0, "folder_create NULL out_id");
    CHECK(bh_folder_rename(h, 1, NULL) < 0, "folder_rename NULL name");
    CHECK(bh_tab_set_folder(h, NULL, 1) < 0, "tab_set_folder NULL key");
    CHECK(bh_folder_create(h, 1, bad_utf8, &dummy_id) == -3,
          "folder_create invalid UTF-8 == -3");
    CHECK(bh_folder_rename(h, 1, bad_utf8) == -3,
          "folder_rename invalid UTF-8 == -3");
    CHECK(bh_tab_set_folder(h, bad_utf8, 1) == -3,
          "tab_set_folder invalid UTF-8 == -3");
    CHECK(blood_last_trap_code() == 0, "null/invalid guards do not trap");

    /* Default workspace list */
    char *ws_json = bh_workspace_list_json(h);
    CHECK(ws_json != NULL && strstr(ws_json, "Personal") != NULL, "default workspace Personal");
    bh_str_free(ws_json);

    /* Create workspace */
    uint64_t work_id = 0;
    CHECK(bh_workspace_create(h, "Work", "briefcase", "blue", 2, &work_id) == 0,
          "create Work workspace");
    CHECK(work_id > 1, "work_id > 1");

    ws_json = bh_workspace_list_json(h);
    CHECK(ws_json != NULL && strstr(ws_json, "\"Work\"") != NULL &&
              strstr(ws_json, "\"briefcase\"") != NULL &&
              strstr(ws_json, "\"blue\"") != NULL,
          "Work workspace in list json");
    bh_str_free(ws_json);

    /* Rebind workspace container ID and reject unknown workspace */
    CHECK(bh_workspace_set_container(h, 9999, 12) == -4,
          "bh_workspace_set_container missing workspace returns BH_ERR_NOT_FOUND");
    CHECK(bh_workspace_set_container(h, work_id, 12) == 0,
          "bh_workspace_set_container updates Work container to 12");
    ws_json = bh_workspace_list_json(h);
    CHECK(ws_json != NULL && strstr(ws_json, "\"user_context_id\":12") != NULL,
          "updated container id visible in workspace list");
    bh_str_free(ws_json);
    CHECK(bh_workspace_set_container(h, work_id, 2) == 0,
          "bh_workspace_set_container restores Work container to 2");

    /* Upsert tabs (Personal ws=1 ctx=0, plus Work via ws=0 ctx=2 reconciliation) */
    const uint64_t now_ms = 10000000ULL;
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-1", "GitHub — Blood",
                        "https://github.com/anomalyco/blood", now_ms - 5000ULL, 8) == 0,
          "upsert tab-1 (active)");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-2", "Old Research",
                        "https://example.com/old", now_ms - 3600000ULL, 0) == 0,
          "upsert tab-2 (idle)");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-3", "Docs Draft",
                        "https://example.com/docs", now_ms - 4000ULL, 0) == 0,
          "upsert tab-3");
    /* In-place update of tab-3 */
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-3", "Docs Reference",
                        "https://example.com/docs/ref", now_ms - 2000ULL, 0) == 0,
          "update tab-3 in-place");
    /* Additional tabs for split 4-pane cap test */
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-4", "Notes",
                        "https://example.com/notes", now_ms - 1000ULL, 0) == 0,
          "upsert tab-4");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-5", "Board",
                        "https://example.com/board", now_ms - 900ULL, 0) == 0,
          "upsert tab-5");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-6", "Extra",
                        "https://example.com/extra", now_ms - 800ULL, 0) == 0,
          "upsert tab-6");
    /* workspace_id == 0 reconciles via user_context_id == 2 -> work_id */
    CHECK(bh_tab_upsert(h, 1, 0, 2, "tab-work", "Sprint Plan",
                        "https://work.example/sprint", now_ms - 300ULL, 0) == 0,
          "upsert tab-work via ctx reconciliation");

    /* Workspace switch filtering */
    char *sw_personal = bh_workspace_switch_json(h, 1, 1);
    CHECK(sw_personal != NULL &&
              strstr(sw_personal, "\"tab-1\"") != NULL &&
              strstr(sw_personal, "\"tab-2\"") != NULL &&
              strstr(sw_personal, "\"tab-3\"") != NULL &&
              strstr(sw_personal, "\"tab-work\"") == NULL,
          "switch to Personal returns Personal tabs only");
    bh_str_free(sw_personal);

    char *sw_work = bh_workspace_switch_json(h, 1, work_id);
    CHECK(sw_work != NULL &&
              strstr(sw_work, "\"tab-work\"") != NULL &&
              strstr(sw_work, "\"tab-1\"") == NULL,
          "switch to Work returns Work tabs only");
    bh_str_free(sw_work);

    /* Switch back to Personal so split panes on ws=1 are visible to suspender */
    sw_personal = bh_workspace_switch_json(h, 1, 1);
    CHECK(sw_personal != NULL, "switch back to Personal");
    bh_str_free(sw_personal);

    /* Unknown workspace switch returns NULL */
    CHECK(bh_workspace_switch_json(h, 1, 9999) == NULL, "unknown workspace switch returns NULL");

    /* Essentials */
    CHECK(bh_essential_set(h, "ess-mail", "Mail Inbox", "https://mail.example.com", 0, 1) == 0,
          "add essential");
    char *ess_list = bh_essential_list_json(h);
    CHECK(ess_list != NULL &&
              strstr(ess_list, "\"key\":\"ess-mail\"") != NULL &&
              strstr(ess_list, "\"title\":\"Mail Inbox\"") != NULL &&
              strstr(ess_list, "\"url\":\"https://mail.example.com\"") != NULL &&
              strstr(ess_list, "\"user_context_id\":0") != NULL,
          "bh_essential_list_json lists added essential");
    bh_str_free(ess_list);

    /* Split create (2 panes) -> add 3rd -> add 4th -> reject 5th -> resize */
    int32_t split_id = bh_split_mutate(
        h, 1, 1, "{\"op\":\"create\",\"tab_keys\":[\"tab-1\",\"tab-3\"]}");
    CHECK(split_id > 0, "split create returns positive split_id");

    char op_buf[256];
    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"add\",\"split_id\":%d,\"tab_key\":\"tab-4\"}", split_id);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) == 0, "split add 3rd pane");

    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"add\",\"split_id\":%d,\"tab_key\":\"tab-5\"}", split_id);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) == 0, "split add 4th pane");

    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"add\",\"split_id\":%d,\"tab_key\":\"tab-6\"}", split_id);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) == -5, "split reject 5th pane with BH_ERR_SPLIT_LIMIT");

    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"resize\",\"split_id\":%d,\"ratios\":[0.4,0.2,0.2,0.2]}", split_id);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) == 0, "split resize");

    /* Suspender poll: tab-2 idle 1h -> candidate; tab-1 (active+split), tab-3 (split) protected */
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-exempt", "Exempt Old",
                        "https://example.com/exempt", now_ms - 3600000ULL, 16) == 0,
          "upsert exempt idle tab");
    /* Background attribute update with now_ms=0 and FLAG_KEEP_EXEMPT(64) preserves both */
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-exempt", "Exempt Old Retitled",
                        "https://example.com/exempt", 0, 64) == 0,
          "background upsert keeps exempt and last_active_ms");
    CHECK(bh_tab_upsert(h, 1, 1, 0, "tab-2", "Old Research Retitled",
                        "https://example.com/old", 0, 64) == 0,
          "background upsert keeps tab-2 idle last_active_ms");
    char *poll_json = bh_suspender_poll_json(h, now_ms, 1800000ULL, 300000ULL, 60000ULL);
    CHECK(poll_json != NULL &&
              strstr(poll_json, "\"tab-2\"") != NULL &&
              strstr(poll_json, "\"tab-1\"") == NULL &&
              strstr(poll_json, "\"tab-3\"") == NULL &&
              strstr(poll_json, "\"tab-exempt\"") == NULL,
          "suspender poll flags idle tab-2 and protects active/split/exempt tabs");
    bh_str_free(poll_json);

    /* Fuzzy search */
    char *search_json = bh_search_json(h, "git", 10);
    CHECK(search_json != NULL &&
              strstr(search_json, "\"tab-1\"") != NULL &&
              strstr(search_json, "GitHub") != NULL,
          "search finds tab-1");
    bh_str_free(search_json);

    char *ref_search = bh_search_json(h, "Docs Reference", 5);
    CHECK(ref_search != NULL &&
              strstr(ref_search, "\"tab-3\"") != NULL &&
              strstr(ref_search, "Docs Draft") == NULL,
          "search reflects in-place title update of tab-3");
    bh_str_free(ref_search);

    char *ess_search = bh_search_json(h, "mail", 5);
    CHECK(ess_search != NULL &&
              strstr(ess_search, "\"essential\"") != NULL &&
              strstr(ess_search, "\"ess-mail\"") != NULL,
          "search finds essential");
    bh_str_free(ess_search);

    /* Removing essential succeeds and removes it from search */
    CHECK(bh_essential_set(h, "ess-mail", NULL, NULL, 0, 0) == 0, "disable essential with NULL title/url");
    char *ess_after = bh_search_json(h, "mail", 5);
    CHECK(ess_after != NULL && strstr(ess_after, "\"ess-mail\"") == NULL,
          "disabled essential absent from search");
    bh_str_free(ess_after);

    /* Close tab removes from split and tabs */
    CHECK(bh_tab_close(h, "tab-5") == 0, "close tab-5 in split");
    CHECK(bh_tab_close(h, "tab-5") < 0, "closing already-closed tab fails");

    /* Remove two more panes via split remove + tab_close to dissolve split cleanly */
    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"remove\",\"split_id\":%d,\"tab_key\":\"tab-4\"}", split_id);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) == 0, "split remove tab-4");
    CHECK(bh_tab_close(h, "tab-3") == 0, "close tab-3 dissolves 2-pane split");
    /* After dissolution, split_id is gone */
    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"add\",\"split_id\":%d,\"tab_key\":\"tab-6\"}", split_id);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) < 0, "dissolved split no longer exists");

    /* Explicit dissolve op removes split and allows immediate re-split of same tabs */
    int32_t sd1 = bh_split_mutate(
        h, 1, 1, "{\"op\":\"create\",\"tab_keys\":[\"tab-1\",\"tab-6\"]}");
    CHECK(sd1 > 0, "create split before explicit dissolve");
    CHECK(bh_split_mutate(
              h, 1, 1, "{\"op\":\"create\",\"tab_keys\":[\"tab-1\",\"tab-6\"]}") == -6,
          "re-split before dissolve returns BH_ERR_DUPLICATE_TAB");
    snprintf(op_buf, sizeof(op_buf),
             "{\"op\":\"dissolve\",\"split_id\":%d}", sd1);
    CHECK(bh_split_mutate(h, 1, 1, op_buf) == 0, "explicit dissolve with split_id");
    int32_t sd2 = bh_split_mutate(
        h, 1, 1, "{\"op\":\"create\",\"tab_keys\":[\"tab-1\",\"tab-6\"]}");
    CHECK(sd2 > sd1, "immediate re-split succeeds after dissolve");
    CHECK(bh_split_mutate(h, 1, 1, "{\"op\":\"dissolve\"}") == 0,
          "explicit dissolve without split_id");
    CHECK(bh_split_mutate(h, 1, 1, "{\"op\":\"dissolve\"}") == -4,
          "dissolve when no split exists returns BH_ERR_NOT_FOUND");

    /* Save and reload across destroy + init */
    /* Add persistent essential and folders before save */
    CHECK(bh_essential_set(h, "ess-cal", "Calendar", "https://cal.example.com", 2, 1) == 0,
          "add persistent essential ess-cal");

    uint64_t folder_personal = 0;
    uint64_t folder_work = 0;
    CHECK(bh_folder_create(h, 9999, "Ghost", &folder_personal) == -4,
          "folder_create missing workspace returns BH_ERR_NOT_FOUND");
    CHECK(bh_folder_create(h, 1, "Research", &folder_personal) == 0 && folder_personal > 0,
          "create Personal folder Research");
    CHECK(bh_folder_create(h, work_id, "Sprint", &folder_work) == 0 && folder_work > folder_personal,
          "create Work folder Sprint");

    char *fl_personal = bh_folder_list_json(h, 1);
    CHECK(fl_personal != NULL &&
              strstr(fl_personal, "\"name\":\"Research\"") != NULL &&
              strstr(fl_personal, "\"collapsed\":false") != NULL &&
              strstr(fl_personal, "\"Sprint\"") == NULL,
          "folder_list_json(1) lists Personal folders only");
    bh_str_free(fl_personal);

    char *fl_all = bh_folder_list_json(h, 0);
    CHECK(fl_all != NULL &&
              strstr(fl_all, "\"Research\"") != NULL &&
              strstr(fl_all, "\"Sprint\"") != NULL,
          "folder_list_json(0) lists all workspaces' folders");
    bh_str_free(fl_all);

    CHECK(bh_folder_rename(h, folder_personal, "Reading List") == 0,
          "rename folder_personal to Reading List");
    CHECK(bh_folder_rename(h, 9999, "Ghost") == -4,
          "rename missing folder returns BH_ERR_NOT_FOUND");
    CHECK(bh_folder_set_collapsed(h, folder_personal, 1) == 0,
          "collapse folder_personal");
    CHECK(bh_folder_set_collapsed(h, 9999, 1) == -4,
          "collapse missing folder returns BH_ERR_NOT_FOUND");

    fl_personal = bh_folder_list_json(h, 1);
    CHECK(fl_personal != NULL &&
              strstr(fl_personal, "\"name\":\"Reading List\"") != NULL &&
              strstr(fl_personal, "\"collapsed\":true") != NULL,
          "renamed and collapsed folder visible in folder_list_json");
    bh_str_free(fl_personal);

    CHECK(bh_tab_set_folder(h, "tab-1", folder_personal) == 0,
          "assign tab-1 to folder_personal");
    CHECK(bh_tab_set_folder(h, "tab-work", folder_work) == 0,
          "assign tab-work to folder_work");
    CHECK(bh_tab_set_folder(h, "tab-1", folder_work) == -4,
          "cross-workspace tab_set_folder returns BH_ERR_NOT_FOUND");
    CHECK(bh_tab_set_folder(h, "no-such-tab", folder_personal) == -4,
          "missing tab tab_set_folder returns BH_ERR_NOT_FOUND");

    char expected_map[64];
    snprintf(expected_map, sizeof(expected_map), "\"tab-1\":%llu",
             (unsigned long long)folder_personal);
    char *tf_personal = bh_tab_folders_json(h, 1);
    CHECK(tf_personal != NULL &&
              strstr(tf_personal, expected_map) != NULL &&
              strstr(tf_personal, "\"tab-2\"") == NULL &&
              strstr(tf_personal, "\"tab-work\"") == NULL,
          "tab_folders_json(1) maps tab-1 to folder_personal only");
    bh_str_free(tf_personal);

    char *folder_search = bh_search_json(h, "Reading", 10);
    CHECK(folder_search != NULL &&
              strstr(folder_search, "\"kind\":\"folder\"") != NULL &&
              strstr(folder_search, "\"Reading List\"") != NULL &&
              strstr(folder_search, "\"Personal\"") != NULL,
          "search_json finds folder hit with workspace subtitle");
    bh_str_free(folder_search);

    CHECK(bh_state_save(h) == 0, "bh_state_save");
    bh_destroy(h);
    CHECK(bh_state_save(h) < 0, "use after destroy returns error");

    uint64_t h2 = bh_init(tmpdir);
    CHECK(h2 != 0, "reload bh_init != 0");
    char *ws_json2 = bh_workspace_list_json(h2);
    CHECK(ws_json2 != NULL && strstr(ws_json2, "\"Work\"") != NULL,
          "reloaded state preserves Work workspace");
    bh_str_free(ws_json2);

    char *ess_list2 = bh_essential_list_json(h2);
    CHECK(ess_list2 != NULL &&
              strstr(ess_list2, "\"key\":\"ess-cal\"") != NULL &&
              strstr(ess_list2, "\"user_context_id\":2") != NULL,
          "reloaded state preserves ess-cal in essential_list_json");
    bh_str_free(ess_list2);

    char *fl_all2 = bh_folder_list_json(h2, 0);
    CHECK(fl_all2 != NULL &&
              strstr(fl_all2, "\"Reading List\"") != NULL &&
              strstr(fl_all2, "\"collapsed\":true") != NULL &&
              strstr(fl_all2, "\"Sprint\"") != NULL,
          "reloaded state preserves folders and collapsed state");
    bh_str_free(fl_all2);

    char *tf_personal2 = bh_tab_folders_json(h2, 1);
    CHECK(tf_personal2 != NULL && strstr(tf_personal2, expected_map) != NULL,
          "reloaded state preserves tab-1 folder assignment");
    bh_str_free(tf_personal2);

    /* Pinning tab-work clears its folder_id */
    CHECK(bh_tab_upsert(h2, 1, work_id, 2, "tab-work", "Sprint Plan",
                        "https://work.example/sprint", now_ms, 1) == 0,
          "pin tab-work clears folder_id");
    char *tf_work2 = bh_tab_folders_json(h2, work_id);
    CHECK(tf_work2 != NULL && strstr(tf_work2, "\"tab-work\"") == NULL,
          "pinned tab-work removed from tab_folders_json");
    bh_str_free(tf_work2);

    /* Deleting folder ungroups tabs without closing them */
    CHECK(bh_folder_delete(h2, folder_personal) == 0, "delete folder_personal");
    CHECK(bh_folder_delete(h2, folder_personal) == -4,
          "deleting already-deleted folder returns BH_ERR_NOT_FOUND");
    char *fl_personal2 = bh_folder_list_json(h2, 1);
    CHECK(fl_personal2 != NULL && strstr(fl_personal2, "\"Reading List\"") == NULL,
          "deleted folder absent from folder_list_json");
    bh_str_free(fl_personal2);

    char *tf_after_del = bh_tab_folders_json(h2, 1);
    CHECK(tf_after_del != NULL && strstr(tf_after_del, "\"tab-1\"") == NULL,
          "deleted folder ungroups tab-1");
    bh_str_free(tf_after_del);

    char *search2 = bh_search_json(h2, "git", 10);
    CHECK(search2 != NULL && strstr(search2, "\"tab-1\"") != NULL,
          "reloaded state preserves tab-1 after folder delete");
    bh_str_free(search2);
    bh_destroy(h2);

    /* Corrupt snapshot recovery */
    CHECK(write_corrupt_snapshot(tmpdir) == 0, "write corrupt snapshot");
    uint64_t h3 = bh_init(tmpdir);
    CHECK(h3 != 0, "bh_init recovers from corrupt snapshot");
    char *ws_json3 = bh_workspace_list_json(h3);
    CHECK(ws_json3 != NULL &&
              strstr(ws_json3, "\"Personal\"") != NULL &&
              strstr(ws_json3, "\"Work\"") == NULL,
          "corrupt snapshot falls back to default Personal workspace");
    bh_str_free(ws_json3);
    bh_destroy(h3);

    cleanup_dir(tmpdir);
    dlclose(lib);

    if (g_failures > 0) {
        fprintf(stderr, "FAILED: %d check(s) failed\n", g_failures);
        return 1;
    }
    printf("PASS: ffi_smoke all checks passed\n");
    return 0;
}
