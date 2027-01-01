#include <stdint.h>

#ifdef __APPLE__
#include <libproc.h>
#include <stddef.h>
#include <sys/sysctl.h>
#include <unistd.h>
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
#else
    return 0;
#endif
}
