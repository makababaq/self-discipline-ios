import Capacitor
import Foundation
import HealthKit

class HealthViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppleHealthPlugin())
    }
}

@objc(AppleHealthPlugin)
public class AppleHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleHealthPlugin"
    public let jsName = "AppleHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise)
    ]

    private let store = HKHealthStore()
    private let energyType = HKObjectType.quantityType(forIdentifier: .activeEnergyBurned)!

    @objc func read(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable(),
              Bundle.main.object(forInfoDictionaryKey: "NSHealthShareUsageDescription") != nil else {
            call.reject("当前环境无法使用 Apple 健康", "HEALTH_UNAVAILABLE")
            return
        }
        guard let start = call.getDouble("start"), let end = call.getDouble("end"),
              let sleepStart = call.getDouble("sleepStart"),
              sleepStart <= start, start < end, end - sleepStart <= 92 * 86400000 else {
            call.reject("请选择有效日期", "HEALTH_RANGE")
            return
        }
        var queries = [(HKSampleType, Date)]()
        let from = Date(timeIntervalSince1970: start / 1000)
        let to = Date(timeIntervalSince1970: end / 1000)
        if call.getBool("weight") == true, let type = HKObjectType.quantityType(forIdentifier: .bodyMass) {
            queries.append((type, from))
        }
        if call.getBool("sleep") == true, let type = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            queries.append((type, Date(timeIntervalSince1970: sleepStart / 1000)))
        }
        if call.getBool("workout") == true {
            queries.append((HKObjectType.workoutType(), from))
        }
        guard !queries.isEmpty else {
            call.reject("请选择要读取的项目", "HEALTH_EMPTY")
            return
        }
        var types = Set<HKObjectType>(queries.map { $0.0 as HKObjectType })
        if call.getBool("workout") == true { types.insert(energyType) }
        // Do not request write access. A successful request does not imply read consent.
        store.requestAuthorization(toShare: [], read: types) { [self] success, error in
            guard success, error == nil else {
                call.reject("无法请求健康读取权限", "HEALTH_AUTH")
                return
            }
            self.query(queries[...], until: to, collected: [], call: call)
        }
    }

    private func query(_ pending: ArraySlice<(HKSampleType, Date)>, until end: Date,
                       collected: [JSObject], call: CAPPluginCall) {
        guard let (type, start) = pending.first else {
            call.resolve(["samples": collected])
            return
        }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        let request = HKSampleQuery(sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit,
                                    sortDescriptors: nil) { [self] _, results, error in
            guard error == nil else {
                call.reject("暂时无法读取健康数据", "HEALTH_QUERY")
                return
            }
            let rows = (results ?? []).compactMap { self.convert($0) }
            self.query(pending.dropFirst(), until: end, collected: collected + rows, call: call)
        }
        store.execute(request)
    }

    private func convert(_ sample: HKSample) -> JSObject? {
        let start = sample.startDate.timeIntervalSince1970 * 1000
        let end = sample.endDate.timeIntervalSince1970 * 1000
        if let mass = sample as? HKQuantitySample {
            return ["kind": "weight", "start": start, "kg": mass.quantity.doubleValue(for: .gramUnit(with: .kilo))]
        }
        if let sleep = sample as? HKCategorySample {
            // Raw values support both legacy asleep and the newer core, deep and REM stages.
            let state: String
            switch sleep.value {
            case 1, 3, 4, 5: state = "asleep"
            case 2: state = "awake"
            default: return nil // In bed is not necessarily asleep.
            }
            return ["kind": "sleep", "state": state, "start": start, "end": end]
        }
        guard let workout = sample as? HKWorkout else { return nil }
        var row: JSObject = [
            "kind": "workout", "activity": activityName(workout.workoutActivityType),
            "start": start, "end": end, "minutes": workout.duration / 60
        ]
        var energy: HKQuantity?
        if #available(iOS 16.0, *) {
            energy = workout.statistics(for: energyType)?.sumQuantity()
        }
        if let burned = energy ?? workout.totalEnergyBurned {
            row["kcal"] = burned.doubleValue(for: .kilocalorie())
        }
        return row
    }

    private func activityName(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: return "Running"
        case .walking: return "Walking"
        case .cycling: return "Cycling"
        case .swimming: return "Swimming"
        case .rowing: return "Rowing"
        case .elliptical: return "Elliptical"
        case .jumpRope: return "JumpRope"
        case .badminton: return "Badminton"
        case .hiking: return "Hiking"
        case .highIntensityIntervalTraining: return "HighIntensityIntervalTraining"
        case .traditionalStrengthTraining: return "TraditionalStrengthTraining"
        case .functionalStrengthTraining: return "FunctionalStrengthTraining"
        case .coreTraining: return "CoreTraining"
        case .pilates: return "Pilates"
        case .yoga: return "Yoga"
        case .dance: return "Dance"
        case .soccer: return "Soccer"
        case .basketball: return "Basketball"
        case .tableTennis: return "TableTennis"
        case .tennis: return "Tennis"
        case .stairClimbing: return "StairClimbing"
        case .mindAndBody: return "MindAndBody"
        case .mixedCardio: return "MixedCardio"
        default:
            if #available(iOS 14.0, *) {
                if type == .cooldown { return "Cooldown" }
                if type == .cardioDance || type == .socialDance { return "Dance" }
            }
            return "Other"
        }
    }
}
