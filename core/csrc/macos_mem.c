#include <stdint.h>

#ifdef __APPLE__
#include <libproc.h>
#include <stddef.h>
#include <sys/sysctl.h>
#include <unistd.h>
#elif defined(__linux__)
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#elif defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <psapi.h>
#endif

uint32_t bh_macos_mem_pressure_level(void) {
#ifdef __APPLE__
    int level = 0;
    size_t size = sizeof(level);
    if (sysctlbyname("kern.memorystatus_vm_pressure_level", &level, &size, NULL, 0) != 0
        || size != sizeof(level)) {
        return 0;
    }
    if (level >= 4) return 2;
    if (level >= 2) return 1;
    return 0;
#elif defined(__linux__)
    FILE *psi = fopen("/proc/pressure/memory", "r");
    if (psi != NULL) {
        char line[256];
        double avg10 = -1.0;
        while (fgets(line, sizeof(line), psi) != NULL) {
            if (strncmp(line, "some ", 5) == 0) {
                const char *p = strstr(line, "avg10=");
                if (p != NULL) {
                    avg10 = strtod(p + 6, NULL);
                }
                break;
            }
        }
        fclose(psi);
        if (avg10 >= 0.0) {
            if (avg10 >= 40.0) return 2;
            if (avg10 >= 10.0) return 1;
            return 0;
        }
    }

    FILE *meminfo = fopen("/proc/meminfo", "r");
    if (meminfo == NULL) {
        return 0;
    }
    uint64_t total_kb = 0;
    uint64_t avail_kb = 0;
    int has_avail = 0;
    char line[256];
    while (fgets(line, sizeof(line), meminfo) != NULL) {
        if (strncmp(line, "MemTotal:", 9) == 0) {
            total_kb = strtoull(line + 9, NULL, 10);
        } else if (strncmp(line, "MemAvailable:", 13) == 0) {
            avail_kb = strtoull(line + 13, NULL, 10);
            has_avail = 1;
        }
        if (total_kb > 0 && has_avail) {
            break;
        }
    }
    fclose(meminfo);
    if (total_kb == 0 || !has_avail) {
        return 0;
    }
    uint64_t avail_pct = (avail_kb * 100) / total_kb;
    if (avail_pct < 10) return 2;
    if (avail_pct < 20) return 1;
    return 0;
#elif defined(_WIN32)
    MEMORYSTATUSEX st;
    st.dwLength = sizeof(st);
    if (!GlobalMemoryStatusEx(&st)) {
        return 0;
    }
    if (st.dwMemoryLoad >= 90) return 2;
    if (st.dwMemoryLoad >= 75) return 1;
    return 0;
#else
    return 0;
#endif
}

uint64_t bh_macos_process_rss_bytes(void) {
#ifdef __APPLE__
    struct rusage_info_v4 info;
    if (proc_pid_rusage(getpid(), RUSAGE_INFO_V4, (rusage_info_t *)&info) != 0) {
        return 0;
    }
    return (uint64_t)info.ri_resident_size;
#elif defined(__linux__)
    FILE *f = fopen("/proc/self/status", "r");
    if (f == NULL) {
        return 0;
    }
    uint64_t rss_kb = 0;
    char line[256];
    while (fgets(line, sizeof(line), f) != NULL) {
        if (strncmp(line, "VmRSS:", 6) == 0) {
            rss_kb = strtoull(line + 6, NULL, 10);
            break;
        }
    }
    fclose(f);
    return rss_kb * 1024ULL;
#elif defined(_WIN32)
    PROCESS_MEMORY_COUNTERS pmc = {0};
    pmc.cb = sizeof(pmc);
    if (!K32GetProcessMemoryInfo(GetCurrentProcess(), &pmc, sizeof(pmc))) {
        return 0;
    }
    return (uint64_t)pmc.WorkingSetSize;
#else
    return 0;
#endif
}
