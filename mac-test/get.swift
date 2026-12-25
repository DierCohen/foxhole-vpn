// Each line in is an address to open, on one URLSession: a connection stays open between them
import Foundation
setbuf(stdout, nil)
let s = URLSession(configuration: .ephemeral)
while let l = readLine() {
  let t = Date(), over = DispatchSemaphore(value: 0)
  var r = URLRequest(url: URL(string: l)!)
  r.timeoutInterval = 6
  s.dataTask(with: r) { d, _, e in
    let n = d?.count ?? 0
    print("\(e == nil ? (n > 20 ? "\(n) bytes" : String(decoding: d!, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) : e!.localizedDescription), \(Int(-t.timeIntervalSinceNow * 1000)) ms")
    over.signal()
  }.resume()
  over.wait()
}
