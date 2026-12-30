require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'RideSafety'
  s.version = package['version']
  s.summary = package['description']
  s.license = 'UNLICENSED'
  s.homepage = 'https://github.com/NIKILJ278/know-my-bike-app'
  s.author = 'Know My Bike'
  s.source = { :git => 'https://github.com/NIKILJ278/know-my-bike-app.git', :tag => s.version.to_s }
  s.source_files = 'ios/Plugin/**/*.swift'
  s.ios.deployment_target = '13.0'
  s.weak_frameworks = 'Messages'
  s.dependency 'Capacitor'
  s.swift_version = '5.1'
end
